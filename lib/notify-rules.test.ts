import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalRequestText, notificationText, pickRecipients, reviewResultText, snippet, type NotifyMember } from "./notify-rules.ts";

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

test("approval request names the author, recipient and review link", () => {
  const t = approvalRequestText({ author: "Ana", to: "maria@lib.org", subject: "Laptops", url: "https://app/outbox" });
  assert.match(t, /^Ana wrote an email that needs an admin's OK before it's sent\.\nTo: maria@lib\.org\nSubject: Laptops\n\nReview it: https:\/\/app\/outbox\n/);
});

test("sent-back email carries the note and the text; approved one doesn't repeat the text", () => {
  const p = { reviewer: "Sam", to: "maria@lib.org", subject: "Hi", note: "Add the date", body: "Dear Maria", url: "https://app/outbox" };
  const back = reviewResultText({ ...p, approved: false });
  assert.match(back, /^Sam sent back your email to maria@lib\.org\. It was not sent\.\n\nTheir note: Add the date\n\nSubject: Hi\n\nDear Maria\n\nOpen it:/);
  const ok = reviewResultText({ ...p, approved: true, note: null });
  assert.match(ok, /^Sam approved your email to maria@lib\.org\. It has been sent\.\n\nSubject: Hi\n\nOpen it:/);
  assert.doesNotMatch(ok, /Dear Maria/);
  assert.doesNotMatch(reviewResultText({ ...p, approved: false, note: null }), /Their note/);
});
