import { test } from "node:test";
import assert from "node:assert/strict";
import { accessRequestText, approvalRequestText, confirmAddressText, pickRecipients, reviewResultText, snippet, threadSubject, tokenHash, type NotifyMember, updateText, welcomeText } from "./notify-rules.ts";

const m = (email: string, role: "admin" | "member" = "member", active = true): NotifyMember => ({ id: email, email, role, active });
const admin = m("admin@x", "admin");
const goneAdmin = m("gone-admin@x", "admin", false);
const all = [admin, goneAdmin, m("a@x"), m("b@x")];
const emails = (ms: NotifyMember[]) => ms.map((x) => x.email);

test("assignees get it, and only active ones, once each", () => {
  assert.deepEqual(emails(pickRecipients({ assignees: [m("a@x"), m("a@x"), m("b@x", "member", false)], owner: m("o@x"), allMembers: all })), ["a@x"]);
});

test("no assignees -> contact owner", () => {
  assert.deepEqual(emails(pickRecipients({ assignees: [], owner: m("o@x"), allMembers: all, fromOutside: true })), ["o@x"]);
});

test("nobody responsible -> active admins only for outside mail, nobody for team updates", () => {
  const input = { assignees: [m("b@x", "member", false)], owner: m("o@x", "member", false), allMembers: all };
  assert.deepEqual(emails(pickRecipients({ ...input, fromOutside: true })), ["admin@x"]);
  assert.deepEqual(pickRecipients(input), []);
});

test("outside mail to a group -> its members, unless someone is assigned; a teammate's email doesn't alert the group", () => {
  const input = { assignees: [], group: [m("a@x"), m("b@x")], owner: m("o@x"), allMembers: all };
  assert.deepEqual(emails(pickRecipients({ ...input, fromOutside: true })), ["a@x", "b@x"]);
  assert.deepEqual(emails(pickRecipients({ ...input, assignees: [m("b@x")], fromOutside: true })), ["b@x"]);
  assert.deepEqual(emails(pickRecipients({ ...input, group: [], fromOutside: true })), ["o@x"], "an empty group falls through");
  assert.deepEqual(emails(pickRecipients(input)), ["o@x"]);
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

test("snippet collapses whitespace and truncates", () => {
  assert.equal(snippet("  Hi\n\n there  team "), "Hi there team");
  assert.equal(snippet("x".repeat(300)).length, 200);
  assert.match(snippet("x".repeat(300)), /…$/);
});

test("update text has the headline, snippet and link", () => {
  const t = updateText({ headline: "New reply from maria@lib.org", snippet: "hi", url: "https://app/threads/1" });
  assert.match(t, /^New reply from maria@lib\.org\n\nhi\n\nOpen the thread: https:\/\/app\/threads\/1\n/);
  assert.match(updateText({ headline: "Ana assigned you", url: "u" }), /^Ana assigned you\n\nOpen the thread: u/);
});

test("approval request names the author, recipient and review link", () => {
  const t = approvalRequestText({ author: "Ana", to: "maria@lib.org", subject: "Laptops", url: "https://app/outbox" });
  assert.match(t, /^Ana has an email waiting for your OK\.\nTo: maria@lib\.org\nSubject: Laptops\n\nReview it: https:\/\/app\/outbox\n/);
});

test("sent-back email carries the note and the text; approved one doesn't repeat the text", () => {
  const p = { reviewer: "Sam", to: "maria@lib.org", subject: "Hi", note: "Add the date", body: "Dear Maria", url: "https://app/outbox" };
  const back = reviewResultText({ ...p, approved: false });
  assert.match(back, /^Sam sent back your email to maria@lib\.org without sending it\.\n\nTheir note: Add the date\n\nSubject: Hi\n\nDear Maria\n\nOpen it:/);
  const ok = reviewResultText({ ...p, approved: true, note: null });
  assert.match(ok, /^Sam approved your email to maria@lib\.org, and it's been sent\.\n\nSubject: Hi\n\nOpen it:/);
  assert.doesNotMatch(ok, /Dear Maria/);
  assert.doesNotMatch(reviewResultText({ ...p, approved: false, note: null }), /Their note/);
});

test("join request and welcome emails", () => {
  const t = accessRequestText({ name: "Jamie", email: "jamie@school.org", note: "Newark chapter", url: "https://app/admin/members" });
  assert.match(t, /^Jamie \(jamie@school\.org\) wants to join TechShare Outreach\.\n\nTheir note: Newark chapter\n\nApprove or reject: https:\/\/app\/admin\/members\n/);
  assert.doesNotMatch(accessRequestText({ name: "J", email: "j@x.org", note: null, url: "u" }), /Their note/);
  assert.match(welcomeText({ name: "Jamie", url: "https://app/login", address: "jamie@x.org" }), /Your TechShare email is jamie@x\.org\./);
  assert.match(welcomeText({ name: "Jamie", url: "https://app/login" }), /^Hi Jamie,\n\nYou're in\.[\s\S]*\n\nSign in with this email address: https:\/\/app\/login$/);
});
