import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalRequestText, confirmAddressText, pickRecipients, reviewResultText, snippet, threadSubject, tokenHash, updateText, type NotifyMember } from "./notify-rules.ts";

const m = (email: string, role: "admin" | "member" = "member", active = true): NotifyMember => ({ id: email, email, role, active });
const admin = m("admin@x", "admin");
const goneAdmin = m("gone-admin@x", "admin", false);
const all = [admin, goneAdmin, m("a@x"), m("b@x")];
const emails = (ms: NotifyMember[]) => ms.map((x) => x.email);

test("assignees get it, and only active ones, once each", () => {
  assert.deepEqual(emails(pickRecipients({ assignees: [m("a@x"), m("a@x"), m("b@x", "member", false)], owner: m("o@x"), allMembers: all })), ["a@x"]);
});

test("no assignees -> contact owner", () => {
  assert.deepEqual(emails(pickRecipients({ assignees: [], owner: m("o@x"), allMembers: all, adminsIfNobody: true })), ["o@x"]);
});

test("nobody responsible -> active admins only for outside mail, nobody for team updates", () => {
  const input = { assignees: [m("b@x", "member", false)], owner: m("o@x", "member", false), allMembers: all };
  assert.deepEqual(emails(pickRecipients({ ...input, adminsIfNobody: true })), ["admin@x"]);
  assert.deepEqual(pickRecipients(input), []);
});

test("whoever caused the update isn't told about it", () => {
  assert.deepEqual(emails(pickRecipients({ assignees: [m("a@x"), m("b@x")], owner: null, allMembers: all, exclude: ["a@x", null] })), ["b@x"]);
  assert.deepEqual(pickRecipients({ assignees: [m("a@x")], owner: m("o@x"), allMembers: all, exclude: ["a@x"] }), [], "sole assignee replying tells nobody");
});

test("thread notifications share one subject", () => {
  assert.equal(threadSubject("Laptop drive"), "[TechShare] Laptop drive");
  assert.equal(threadSubject("  "), "[TechShare] (no subject)");
});

test("confirmation tokens are hashed", () => {
  assert.equal(tokenHash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.match(confirmAddressText({ name: "Ana", url: "https://app/auth/confirm-email?token=t" }), /^Ana asked .*\n\nConfirm it: https:\/\/app\/auth\/confirm-email\?token=t\n/);
});

test("snippet strips HTML, collapses whitespace, truncates", () => {
  assert.equal(snippet(null, "<style>p{}</style><p>Hi&nbsp;there</p>\n<p>  team </p>"), "Hi there team");
  assert.equal(snippet("x".repeat(300), null).length, 200);
  assert.equal(snippet("plain wins", "<b>html</b>"), "plain wins");
});

test("update text has the headline, snippet and link", () => {
  const t = updateText({ headline: "New reply from maria@lib.org", snippet: "hi", url: "https://app/threads/1" });
  assert.match(t, /^New reply from maria@lib\.org\n\nhi\n\nOpen the thread: https:\/\/app\/threads\/1\n/);
  assert.match(updateText({ headline: "Ana assigned you", url: "u" }), /^Ana assigned you\n\nOpen the thread: u/);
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
