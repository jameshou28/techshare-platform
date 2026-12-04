import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const db = new PGlite();
const dir = new URL("./migrations/", import.meta.url);
// Minimal stand-in for Supabase's auth schema and roles.
await db.exec(`
  create role authenticated; create role anon; create role supabase_auth_admin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
`);
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), "utf8"));
await db.exec(`grant usage on schema public to authenticated;
  grant all on all tables in schema public to authenticated;`);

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

test("migrations + RLS + auth hook", () => {}); // assertions above run at import; any failure fails this file
