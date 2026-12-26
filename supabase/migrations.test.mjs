import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const db = new PGlite();
const dir = new URL("./migrations/", import.meta.url);
// Minimal stand-in for Supabase's auth schema and roles.
await db.exec(`
  create role authenticated; create role anon; create role supabase_auth_admin; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  -- Like Supabase: new tables are granted to authenticated as they're created, so a migration's revoke sticks.
  grant usage on schema public to authenticated;
  alter default privileges in schema public grant all on tables to authenticated;
  -- Also like Supabase: new functions are callable by anon and authenticated unless a migration revokes it.
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`);
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), "utf8"));

const one = async (sql, p) => (await db.query(sql, p)).rows[0];
const asUser = async (uid, fn) => {
  await db.exec(`set role authenticated; select set_config('test.uid', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec(`reset role;`); }
};

// Invite-only hook
await db.exec(`insert into members (email, role) values ('admin@x.org','admin'), ('vol@x.org','member'), ('gone@x.org','member');
  update members set active = false where email = 'gone@x.org';`);
const hook = async (email) => (await one(`select hook_invite_only($1::jsonb) r`, [JSON.stringify({ user: { email } })])).r;
assert.deepEqual(await hook("Admin@X.org"), {}, "invited (case-insensitive) is allowed");
assert.equal((await hook("stranger@x.org")).error.http_code, 403, "stranger rejected");
assert.equal((await hook("gone@x.org")).error.http_code, 403, "deactivated rejected");

// Signup links member
const mk = async (email) => (await one(`insert into auth.users (email) values ($1) returning id`, [email])).id;
const adminUid = await mk("admin@x.org"), volUid = await mk("VOL@x.org"), goneUid = await mk("gone@x.org"), strangerUid = await mk("s@x.org");
assert.equal((await one(`select user_id from members where email='vol@x.org'`)).user_id, volUid, "member linked on signup");

// RLS
await db.query(`insert into contacts (email) values ('org@a.com')`); // the server creates contacts (service role)
await assert.rejects(asUser(volUid, () => db.query(`insert into contacts (email) values ('own@a.com')`)), "members can't create contacts directly");
assert.equal((await asUser(volUid, () => one(`select count(*)::int n from contacts`))).n, 1, "member reads");
assert.equal((await asUser(strangerUid, () => one(`select count(*)::int n from contacts`))).n, 0, "non-member sees nothing");
assert.equal((await asUser(goneUid, () => one(`select count(*)::int n from contacts`))).n, 0, "deactivated sees nothing");
await assert.rejects(asUser(strangerUid, () => db.query(`insert into contacts (email) values ('x@b.com')`)), "non-member can't write");
await assert.rejects(asUser(volUid, () => db.query(`insert into members (email) values ('new@x.org')`)), "member can't invite");
await asUser(adminUid, () => db.query(`insert into members (email) values ('new@x.org')`));
assert.equal((await one(`select count(*)::int n from members where email='new@x.org'`)).n, 1, "admin can invite");
await assert.rejects(db.query(`insert into members (email) values ('Caps@x.org')`), "emails must be lowercase");

// Labels + view access
const id = async (sql, p) => (await one(sql, p)).id;
const contact = await id(`select id from contacts limit 1`);
const thread = async () => id(`insert into threads (contact_id) values ($1) returning id`, [contact]);
const label = async (name, restricted) => id(`insert into labels (name, restricted) values ($1, $2) returning id`, [name, restricted]);
const volId = await id(`select id from members where email='vol@x.org'`);
const newId = await id(`select id from members where email='new@x.org'`);
const newUid = await mk("new@x.org");
const sees = async (uid, t) => (await asUser(uid, () => one(`select count(*)::int n from threads where id=$1`, [t]))).n === 1;
const tag = (t, l) => db.query(`insert into thread_labels values ($1, $2)`, [t, l]);

const open = await thread(), board = await thread(), secret = await thread(), both = await thread();
const tagLabel = await label("follow-up", false), boardLabel = await label("board", true), adminOnly = await label("admins only", true);
await db.query(`insert into label_access values ($1, $2)`, [boardLabel, volId]);
await tag(open, tagLabel); await tag(board, boardLabel); await tag(secret, adminOnly);
await tag(both, boardLabel); await tag(both, adminOnly);
await db.query(`insert into messages (thread_id, direction, from_addr) values ($1, 'in', 'a@b.c')`, [secret]);

assert.ok(await sees(volUid, open), "unrestricted label doesn't hide");
assert.ok(await sees(volUid, board), "member on the access list sees it");
assert.ok(!(await sees(newUid, board)), "member not on the list doesn't");
assert.ok(!(await sees(volUid, secret)), "restricted + empty list = admins only");
assert.ok(!(await sees(volUid, both)), "must be on every restricted label's list");
assert.ok(await sees(adminUid, secret), "admins see everything");
assert.equal((await asUser(volUid, () => one(`select count(*)::int n from messages where thread_id=$1`, [secret]))).n, 0, "messages hidden too");
assert.equal((await asUser(volUid, () => one(`select count(*)::int n from thread_labels where thread_id=$1`, [secret]))).n, 0, "labels of hidden threads hidden");

// who may change labels
const r1 = await asUser(volUid, () => db.query(`delete from thread_labels where thread_id=$1 and label_id=$2`, [board, boardLabel]));
assert.equal(r1.affectedRows, 0, "member can't remove a restricted label");
await assert.rejects(asUser(volUid, () => tag(open, boardLabel)), "member can't add a restricted label");
await asUser(volUid, () => tag(board, tagLabel));
assert.equal((await asUser(volUid, () => db.query(`delete from thread_labels where thread_id=$1 and label_id=$2`, [board, tagLabel]))).affectedRows, 1, "member can add/remove unrestricted labels");
await assert.rejects(asUser(volUid, () => db.query(`insert into labels (name) values ('x')`)), "member can't create labels");
await assert.rejects(asUser(volUid, () => db.query(`insert into label_access values ($1, $2)`, [adminOnly, volId])), "member can't grant themselves access");
await assert.rejects(asUser(volUid, () => db.query(`insert into thread_assignees values ($1, $2)`, [board, newId])), "can't assign someone who can't see it");
await asUser(adminUid, () => db.query(`insert into thread_assignees values ($1, $2)`, [board, volId]));
assert.deepEqual((await db.query(`select thread_viewers($1) v`, [board])).rows.map((r) => r.v).sort(), [await id(`select id from members where email='admin@x.org'`), volId].sort(), "viewers = admin + listed member");
await asUser(adminUid, () => db.query(`delete from thread_labels where thread_id=$1 and label_id=$2`, [secret, adminOnly]));
assert.ok(await sees(volUid, secret), "admin removing the restriction reopens it");

// Inbox snippet: text first, else HTML without tags, <style> or <script>
const snip = async (text, html) => (await one(`insert into messages (thread_id, direction, from_addr, text, html) values ($1, 'in', 'a@b.c', $2, $3) returning snippet`, [open, text, html])).snippet;
assert.equal(await snip(null, "<style>p{color:red}</style><p>Hello&nbsp;there,</p>\n<p>Tom &amp; Ana</p><script>x()</script><p>Bye</p>"), "Hello there, Tom & Ana Bye");
assert.equal(await snip("  Plain\n\n text ", "<p>ignored</p>"), "Plain text");
assert.equal((await snip("x".repeat(500), null)).length, 200);

// Approval queue: the server writes drafts; authors see and withdraw their own; only admins review
const adminId = await id(`select id from members where email='admin@x.org'`);
const queue = (author, t) => id(`insert into outbox (author_id, thread_id, to_addr, subject, body, scan) values ($1, $2, 'org@a.com', 'Hi', 'Body', '{"verdict":"ok"}') returning id`, [author, t]);
const outbox = async (uid) => (await asUser(uid, () => db.query(`select id from outbox`))).rows.map((r) => r.id).sort();
const mine = await queue(volId, open), theirs = await queue(newId, null), hidden = await queue(volId, both);
assert.deepEqual(await outbox(volUid), [mine], "authors see their own drafts, not others' or ones on threads they can't see");
assert.deepEqual(await outbox(adminUid), [mine, theirs, hidden].sort(), "admins see every draft");
await assert.rejects(asUser(volUid, () => db.query(`insert into outbox (author_id, to_addr, subject, body, scan) values ($1, 'x@y.z', 's', 'b', '{"verdict":"ok"}')`, [volId])), "members can't queue directly (no made-up scan results)");
assert.equal((await asUser(volUid, () => db.query(`update outbox set status='rejected' where id=$1`, [mine]))).affectedRows, 0, "members can't review");
assert.equal((await asUser(adminUid, () => db.query(`update outbox set status='rejected', reviewed_by=$2 where id=$1`, [theirs, adminId]))).affectedRows, 1, "admins send back");
assert.equal((await asUser(volUid, () => db.query(`delete from outbox where id=$1`, [theirs]))).affectedRows, 0, "can't withdraw someone else's draft");
assert.equal((await asUser(volUid, () => db.query(`delete from outbox where id=$1`, [mine]))).affectedRows, 1, "authors withdraw their own");

// Notification addresses are private and server-written; the notification log is server-only
await db.query(`insert into notify_prefs (member_id, email) values ($1, 'vol.personal@gmail.com'), ($2, 'new.personal@gmail.com')`, [volId, newId]);
await db.query(`insert into notifications (thread_id, member_id, message_id) values ($1, $2, '<n1@x>')`, [open, volId]);
assert.deepEqual((await asUser(volUid, () => db.query(`select email from notify_prefs`))).rows, [{ email: "vol.personal@gmail.com" }], "members read only their own notification address");
assert.equal((await asUser(adminUid, () => db.query(`select email from notify_prefs`))).rows.length, 0, "admins can't read personal addresses either");
await assert.rejects(asUser(volUid, () => db.query(`insert into notify_prefs (member_id, email) values ($1, 'x@y.z')`, [adminId])), "members can't set addresses");
assert.equal((await asUser(volUid, () => db.query(`update notify_prefs set email='me@evil.test'`))).affectedRows, 0, "members can't skip the confirmation link");
assert.equal((await asUser(volUid, () => db.query(`select * from notifications`))).rows.length, 0, "notification log is server-only");
await assert.rejects(db.query(`insert into notify_prefs (member_id, email) values ($1, 'Caps@x.org')`, [adminId]), "addresses are stored lowercase");

// History members can't rewrite
const received = await id(`insert into messages (thread_id, direction, from_addr, text) values ($1, 'in', 'org@a.com', 'hello') returning id`, [open]);
const vol = (sql, p) => asUser(volUid, () => db.query(sql, p));
assert.equal((await vol(`update messages set text='edited' where id=$1`, [received])).affectedRows, 0, "mail can't be edited");
assert.equal((await vol(`delete from messages where id=$1`, [received])).affectedRows, 0, "mail can't be deleted");
assert.equal((await vol(`delete from threads where id=$1`, [open])).affectedRows, 0, "members can't delete threads");
assert.equal((await vol(`delete from contacts`)).affectedRows, 0, "members can't delete contacts");
await db.query(`update contacts set opted_out = true where id=$1`, [contact]);
await assert.rejects(vol(`update contacts set opted_out = false where id=$1`, [contact]), "members can't undo an opt-out");
assert.equal((await vol(`update contacts set stage='meeting', notes='n', updated_at=now() where id=$1`, [contact])).affectedRows, 1, "members still edit the pipeline");
await assert.rejects(vol(`update contacts set email = 'renamed@a.com' where id = $1`, [contact]), "members can't rename a contact out from under its opt-out");
await assert.rejects(vol(`update threads set contact_id = $1 where id = $2`, [contact, open]), "members can't move a thread to another contact");
assert.equal((await vol(`update threads set status = 'done' where id = $1`, [open])).affectedRows, 1, "members still set a thread's status");
await assert.rejects(vol(`insert into threads (contact_id) values ($1)`, [contact]), "members can't create threads directly");
const sent = (sentBy, approvedBy, direction = "out") => db.query(`insert into messages (thread_id, direction, from_addr, sent_by, approved_by) values ($1, $2, 'outreach@x', $3, $4)`, [open, direction, sentBy, approvedBy]);
// The server records sent mail (service role); nobody can insert a message through the API.
await assert.rejects(asUser(volUid, () => sent(volId, null)), "members can't record mail, even their own");
await assert.rejects(asUser(volUid, () => sent(volId, null, "in")), "members can't fake received mail");
await assert.rejects(asUser(adminUid, () => sent(volId, adminId)), "admins can't either");

// Approval claim: one atomic pending -> sending; send back only touches pending drafts
const claimable = await queue(volId, open);
const claim = () => asUser(adminUid, () => db.query(`update outbox set status='sending', claimed_at=now() where id=$1 and status='pending'`, [claimable]));
assert.equal((await claim()).affectedRows, 1, "the first approval claims the draft");
assert.equal((await claim()).affectedRows, 0, "a second approval can't claim it again");
assert.equal((await asUser(adminUid, () => db.query(`update outbox set status='rejected' where id=$1 and status='pending'`, [claimable]))).affectedRows, 0, "send back can't touch a draft being sent");

// Things only admins (or the server) may change
assert.equal((await vol(`update members set needs_approval = false, role = 'admin' where user_id = $1`, [volUid])).affectedRows, 0, "members can't promote themselves or skip approval");
assert.equal((await vol(`update labels set restricted = false where id = $1`, [adminOnly])).affectedRows, 0, "members can't lift a restriction");
for (const r of ["anon", "authenticated"]) {
  assert.equal((await one(`select has_function_privilege($1, 'hook_invite_only(jsonb)', 'execute') ok`, [r])).ok, false, `${r} can't ask the hook who's invited`);
}

// An author can't withdraw a draft while an approval is sending it
const inflight = await queue(volId, open);
await db.query(`update outbox set status = 'sending', claimed_at = now() where id = $1`, [inflight]);
assert.equal((await vol(`delete from outbox where id = $1`, [inflight])).affectedRows, 0, "authors can't withdraw a draft mid-send");

// A contact with mail history can't be deleted (it would take the history and the opt-out with it)
await assert.rejects(db.query(`delete from contacts where id = $1`, [contact]), "contacts with threads can't be deleted");

// No passwords: confirming an address clears any password set before (a stranger's pre-signup)
const pre = await id(`insert into auth.users (email, encrypted_password) values ('pending@x.org', 'attacker-hash') returning id`);
await db.query(`update auth.users set email_confirmed_at = now() where id = $1`, [pre]);
assert.equal((await one(`select encrypted_password from auth.users where id = $1`, [pre])).encrypted_password, "", "first confirmation clears the password");
await db.query(`update auth.users set encrypted_password = 'later' where id = $1`, [pre]);
await db.query(`update auth.users set email = 'pending2@x.org' where id = $1`, [pre]);
assert.equal((await one(`select encrypted_password from auth.users where id = $1`, [pre])).encrypted_password, "later", "only the first confirmation touches it");

// Per-member addresses (0013): from the first name, numbered on clashes, never reserved, admin override kept.
await db.exec(`insert into members (email, name) values ('j1@x.org', 'James Hou'), ('j2@x.org', 'james smith'), ('o@x.org', 'Ó''Brien'), ('i@x.org', 'Info Desk');`);
const aliasOf = async (email) => (await one(`select alias from members where email = $1`, [email])).alias;
assert.equal(await aliasOf("j1@x.org"), "james");
assert.equal(await aliasOf("j2@x.org"), "james2", "a clash gets a number");
assert.equal(await aliasOf("o@x.org"), "brien", "letters outside a-z are dropped");
assert.equal(await aliasOf("i@x.org"), "info2", "a reserved first name gets a number");
assert.equal(await aliasOf("vol@x.org"), null, "no name, no address");
await db.exec(`update members set name = 'Val' where email = 'vol@x.org'`);
assert.equal(await aliasOf("vol@x.org"), "val", "setting a name later fills it in");
await db.exec(`update members set alias = 'jh' where email = 'j1@x.org'; update members set name = 'Jim' where email = 'j1@x.org'`);
assert.equal(await aliasOf("j1@x.org"), "jh", "a renamed member keeps an admin-set address");
for (const bad of ["notify", "Bad", "-x", "a b"]) {
  await assert.rejects(db.query(`update members set alias = $1 where email = 'j2@x.org'`, [bad]), undefined, bad);
}
await assert.rejects(db.query(`update members set alias = 'val' where email = 'j2@x.org'`), /unique|duplicate/);

// Group addresses (0015): a label with an address. Its threads carry the label from the moment they exist.
await db.exec(`insert into members (email, name) values ('p1@x.org', 'Pone'), ('p2@x.org', 'Ptwo'), ('p3@x.org', 'Pthree')`);
const person = {};
for (const p of ["p1", "p2", "p3"]) person[p] = { uid: await mk(`${p}@x.org`), id: await id(`select id from members where email = $1`, [`${p}@x.org`]) };
const group = async (alias, ...people) => {
  const g = await asUser(adminUid, () => id(`insert into labels (name, alias, restricted) values ($1, $1, true) returning id`, [alias]));
  for (const p of people) await asUser(adminUid, () => db.query(`insert into label_access values ($1, $2)`, [g, person[p].id]));
  return g;
};
const edu = await group("eduquality", "p1", "p2");
await group("dev", "p1", "p3");
const mailTo = (alias) => id(`insert into threads (contact_id, mailbox) values ($1, $2) returning id`, [contact, `${alias}@mail.x.org`]);
const eduThread = await mailTo("eduquality"), devThread = await mailTo("dev"), pvtThread = await mailTo("nogroup");
const groupThreadsSeenBy = async (uid) =>
  (await asUser(uid, () => db.query(`select id from threads where id = any ($1)`, [[eduThread, devThread, pvtThread]]))).rows.map((r) => r.id).sort();
assert.deepEqual(await groupThreadsSeenBy(person.p1.uid), [eduThread, devThread, pvtThread].sort(), "in both groups");
assert.deepEqual(await groupThreadsSeenBy(person.p2.uid), [eduThread, pvtThread].sort(), "eduquality only");
assert.deepEqual(await groupThreadsSeenBy(person.p3.uid), [devThread, pvtThread].sort(), "dev only");
assert.deepEqual(await groupThreadsSeenBy(adminUid), [eduThread, devThread, pvtThread].sort(), "admins see every group");
await assert.rejects(asUser(person.p3.uid, () => db.query(`insert into label_access values ($1, $2)`, [edu, person.p3.id])), "can't add yourself to a group");
await assert.rejects(asUser(person.p3.uid, () => db.query(`insert into labels (name, alias) values ('mine', 'mine')`)), "members can't create groups");
await assert.rejects(db.query(`insert into labels (name, alias) values ('Clash', 'pone')`), { code: "23505" }, "a member has it");
await assert.rejects(db.query(`update members set alias = 'dev' where email = 'p1@x.org'`), { code: "23505" }, "a group has it");
await assert.rejects(db.query(`insert into labels (name, alias) values ('Notify', 'notify')`), { code: "23514" }, "reserved");
// 0016: address format, addresses with history, and restricting a group again.
for (const a of ["a..b", "ab."]) await assert.rejects(db.query(`insert into labels (name, alias) values ($1, $1)`, [a]), { code: "23514" }, a);
await assert.rejects(db.query(`insert into labels (name, alias) values ('Old', 'nogroup')`), { code: "23505" }, "old conversations use it");
await asUser(adminUid, () => db.query(`update labels set restricted = false where id = $1`, [edu]));
await asUser(person.p3.uid, () => db.query(`delete from thread_labels where thread_id = $1`, [eduThread]));
assert.equal((await one(`select count(*)::int n from thread_labels where thread_id = $1`, [eduThread])).n, 0, "anyone can unlabel while it's open");
await asUser(adminUid, () => db.query(`update labels set restricted = true where id = $1`, [edu]));
assert.deepEqual(await groupThreadsSeenBy(person.p3.uid), [devThread, pvtThread].sort(), "restricting hides it again");
await db.exec(`insert into members (email, name) values ('dev@x.org', 'Dev Patel')`);
assert.equal(await aliasOf("dev@x.org"), "dev2", "a new member's address skips a group's");

// Trash (0017): admins only, and a trashed thread takes its messages with it.
const trashable = await thread();
await db.query(`insert into messages (thread_id, direction, from_addr) values ($1, 'in', 'a@b.c')`, [trashable]);
const seen = async (uid) => (await asUser(uid, () => one(`select (select count(*) from threads where id = $1)::int t, (select count(*) from messages where thread_id = $1)::int m`, [trashable])));
const setTrash = (uid, v) => asUser(uid, () => db.query(`update threads set deleted_at = $2 where id = $1`, [trashable, v]));
assert.deepEqual(await seen(volUid), { t: 1, m: 1 });
await assert.rejects(setTrash(volUid, new Date()), /row-level security/, "members can't trash");
assert.equal((await setTrash(adminUid, new Date())).affectedRows, 1, "admins can");
assert.deepEqual(await seen(volUid), { t: 0, m: 0 }, "hidden from members, messages too");
assert.deepEqual(await seen(adminUid), { t: 1, m: 1 }, "admins still see it");
assert.equal((await setTrash(volUid, null)).affectedRows, 0, "members can't restore");
assert.equal((await asUser(volUid, () => db.query(`delete from threads where id = $1`, [trashable]))).affectedRows, 0, "or erase");
await setTrash(adminUid, null);
assert.deepEqual(await seen(volUid), { t: 1, m: 1 }, "restored for everyone");
assert.equal((await asUser(volUid, () => db.query(`update threads set status = 'done' where id = $1`, [trashable]))).affectedRows, 1, "members still change status");

// Admin addresses (0018): only admins see the thread and its messages, and nobody can switch that off.
const codes = await id(`insert into threads (contact_id, mailbox, admin_only) values ($1, 'james@x.org', true) returning id`, [contact]);
await db.query(`insert into messages (thread_id, direction, from_addr) values ($1, 'in', 'a@b.c')`, [codes]);
const seesCodes = (uid) => asUser(uid, () => one(`select (select count(*) from threads where id = $1)::int t, (select count(*) from messages where thread_id = $1)::int m`, [codes]));
assert.deepEqual(await seesCodes(volUid), { t: 0, m: 0 }, "hidden from members");
assert.deepEqual(await seesCodes(adminUid), { t: 1, m: 1 }, "admins see it");
await assert.rejects(asUser(volUid, () => db.query(`update threads set admin_only = false where id = $1`, [codes])), /permission denied/);

test("migrations + RLS + auth hook", () => {}); // assertions above run at import; any failure fails this file

// Agent tokens (0010): a member sees and revokes only their own; nobody creates them except the server.
await db.query(`insert into api_tokens (member_id, name, token_hash) values ($1, 'vol laptop', 'h1'), ($2, 'admin laptop', 'h2')`, [volId, adminId]);
assert.deepEqual((await asUser(volUid, () => db.query(`select name from api_tokens`))).rows, [{ name: "vol laptop" }], "members see only their own tokens");
assert.deepEqual((await asUser(adminUid, () => db.query(`select name from api_tokens`))).rows, [{ name: "admin laptop" }], "admins too");
await assert.rejects(asUser(volUid, () => db.query(`insert into api_tokens (member_id, name, token_hash) values ($1, 'x', 'h3')`, [volId])), "members can't mint tokens directly");
assert.equal((await asUser(volUid, () => db.query(`delete from api_tokens where token_hash='h2'`))).affectedRows, 0, "can't revoke someone else's");
assert.equal((await asUser(volUid, () => db.query(`delete from api_tokens where token_hash='h1'`))).affectedRows, 1, "revokes their own");
assert.equal((await asUser(adminUid, () => db.query(`update api_tokens set member_id=$1`, [volId]))).affectedRows, 0, "nobody can reassign a token");

// Join requests (0011): the server creates them; only admins read and decide; one pending per address.
await db.query(`insert into access_requests (email, name) values ('joiner@x.org', 'Joiner')`);
await assert.rejects(db.query(`insert into access_requests (email, name) values ('joiner@x.org', 'Again')`), "one pending request per address");
assert.equal((await asUser(volUid, () => db.query(`select id from access_requests`))).rows.length, 0, "members can't see requests");
assert.equal((await asUser(strangerUid, () => db.query(`select id from access_requests`))).rows.length, 0, "strangers can't either");
await assert.rejects(asUser(strangerUid, () => db.query(`insert into access_requests (email, name) values ('x@y.org', 'X')`)), "nobody inserts directly");
assert.equal((await asUser(volUid, () => db.query(`update access_requests set status='approved'`))).affectedRows, 0, "members can't approve");
assert.equal((await asUser(adminUid, () => db.query(`update access_requests set status='blocked' where email='joiner@x.org'`))).affectedRows, 1, "admins decide");
await db.query(`insert into access_requests (email, name) values ('joiner@x.org', 'Again')`); // not pending any more, so allowed

// OAuth (0012): server-only tables. Nobody signed in can read or write them.
await db.query(`insert into oauth_clients (client_id, client_name, redirect_uris) values ('c1', 'Claude', '{https://claude.ai/api/mcp/auth_callback}')`);
await db.query(`insert into oauth_codes (code_hash, client_id, client_name, member_id, redirect_uri, code_challenge, expires_at) values ('h', 'c1', 'Claude', $1, 'https://claude.ai/api/mcp/auth_callback', 'x', now() + interval '10 minutes')`, [adminId]);
for (const t of ["oauth_clients", "oauth_codes"]) {
  assert.equal((await asUser(adminUid, () => db.query(`select * from ${t}`))).rows.length, 0, `${t} hidden even from admins`);
  assert.equal((await asUser(adminUid, () => db.query(`delete from ${t}`))).affectedRows, 0, `${t} can't be deleted from`);
}
await assert.rejects(asUser(volUid, () => db.query(`insert into oauth_clients (client_id, client_name, redirect_uris) values ('c2', 'x', '{}')`)), "members can't register clients directly");
