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
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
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
await asUser(volUid, () => db.query(`insert into contacts (email) values ('org@a.com')`));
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
await vol(`insert into contacts (email, org_name) values ('up@a.com', 'A') on conflict (email) do update set email = excluded.email, org_name = excluded.org_name`);
await vol(`insert into contacts (email, org_name) values ('up@a.com', 'B') on conflict (email) do update set email = excluded.email, org_name = excluded.org_name`);
assert.equal((await one(`select org_name from contacts where email='up@a.com'`)).org_name, "B", "compose's contact upsert still works");
const sent = (sentBy, approvedBy, direction = "out") => db.query(`insert into messages (thread_id, direction, from_addr, sent_by, approved_by) values ($1, $2, 'outreach@x', $3, $4)`, [open, direction, sentBy, approvedBy]);
await asUser(volUid, () => sent(volId, null)); // members record what they sent
await assert.rejects(asUser(volUid, () => sent(newId, null)), "can't record mail as someone else");
await assert.rejects(asUser(volUid, () => sent(volId, adminId)), "members can't mark mail approved");
await assert.rejects(asUser(volUid, () => sent(volId, null, "in")), "members can't fake received mail");
await asUser(adminUid, () => sent(volId, adminId)); // an admin approving records the author as sender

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

test("migrations + RLS + auth hook", () => {}); // assertions above run at import; any failure fails this file
