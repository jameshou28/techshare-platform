import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationText, pickRecipients, snippet, type NotifyMember } from "./notify-rules.ts";

const m = (email: string, role: "admin" | "member" = "member", active = true): NotifyMember => ({ email, role, active });
const admin = m("admin@x", "admin");
const goneAdmin = m("gone-admin@x", "admin", false);
const all = [admin, goneAdmin, m("a@x"), m("b@x")];

test("assignees get it, and only active ones", () => {
  assert.deepEqual(pickRecipients({ assignees: [m("a@x"), m("b@x", "member", false)], owner: m("o@x"), allMembers: all }), ["a@x"]);
});

test("no assignees -> contact owner", () => {
  assert.deepEqual(pickRecipients({ assignees: [], owner: m("o@x"), allMembers: all }), ["o@x"]);
});

test("no active assignees or owner -> active admins only", () => {
  assert.deepEqual(pickRecipients({ assignees: [m("b@x", "member", false)], owner: m("o@x", "member", false), allMembers: all }), ["admin@x"]);
});

test("snippet strips HTML, collapses whitespace, truncates", () => {
  assert.equal(snippet(null, "<style>p{}</style><p>Hi&nbsp;there</p>\n<p>  team </p>"), "Hi there team");
  assert.equal(snippet("x".repeat(300), null).length, 200);
  assert.equal(snippet("plain wins", "<b>html</b>"), "plain wins");
});

test("notification text has sender, subject and link", () => {
  const t = notificationText({ from: "maria@lib.org", subject: "", snippet: "hi", url: "https://app/threads/1" });
  assert.match(t, /^New reply from maria@lib\.org\nSubject: \(no subject\)\n\nhi\n\nOpen the thread: https:\/\/app\/threads\/1/);
});
