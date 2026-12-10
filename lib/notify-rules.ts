// Pure rules for notifications. No I/O, so node --test runs them directly.
import { createHash } from "node:crypto";

export type NotifyMember = { id: string; email: string; role: "admin" | "member"; active: boolean };

// Who hears about a thread: its assignees; if none, the contact's owner; if none and `adminsIfNobody`
// (new mail from outside), every admin, so a new conversation always reaches someone.
// Deactivated members, and whoever caused the update (`exclude`), are never emailed.
export function pickRecipients<T extends NotifyMember>(input: {
  assignees: T[];
  owner: T | null;
  allMembers: T[];
  adminsIfNobody?: boolean;
  exclude?: (string | null)[];
}): T[] {
  const active = (ms: T[]) => [...new Map(ms.filter((m) => m.active).map((m) => [m.id, m])).values()];
  const assignees = active(input.assignees);
  const owner = input.owner?.active ? [input.owner] : [];
  const admins = input.adminsIfNobody ? active(input.allMembers.filter((m) => m.role === "admin")) : [];
  const picked = assignees.length ? assignees : owner.length ? owner : admins;
  return picked.filter((m) => !input.exclude?.includes(m.id));
}

// Every notification about a thread has the same subject: mail apps only keep one conversation when it matches.
export const threadSubject = (subject: string) => `[TechShare] ${subject.trim() || "(no subject)"}`;

// Tokens in confirmation links are stored hashed, so a database read can't confirm someone else's address.
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

// First ~200 characters of the message as plain text. HTML-only emails get their tags stripped;
// the result only ever goes into a plain-text email, never into HTML.
export function snippet(text: string | null, html: string | null, max = 200): string {
  const raw = text ?? (html ?? "").replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  const flat = raw.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// One update about a thread (new reply, a teammate's email, an assignment).
export function updateText(p: { headline: string; snippet?: string; url: string }): string {
  return [
    p.headline,
    "",
    ...(p.snippet ? [p.snippet, ""] : []),
    `Open the thread: ${p.url}`,
    "",
    "--",
    "You're getting this because you're responsible for this thread in TechShare Outreach.",
    "Replies to this email go nowhere. Reply from the app instead.",
  ].join("\n");
}

export function confirmAddressText(p: { name: string; url: string }): string {
  return [
    `${p.name} asked for TechShare Outreach notifications to be sent to this address.`,
    "",
    `Confirm it: ${p.url}`,
    "",
    "The link works for 24 hours. If this wasn't you, ignore this email and nothing changes.",
  ].join("\n");
}

// To admins when a member's email is waiting for them.
export function approvalRequestText(p: { author: string; to: string; subject: string; url: string }): string {
  return [
    `${p.author} wrote an email that needs an admin's OK before it's sent.`,
    `To: ${p.to}`,
    `Subject: ${p.subject || "(no subject)"}`,
    "",
    `Review it: ${p.url}`,
    "",
    "--",
    "You're getting this because you're a TechShare Outreach admin.",
  ].join("\n");
}

// To the author once an admin has decided. A sent-back email includes the text so nothing is lost.
export function reviewResultText(p: {
  approved: boolean; reviewer: string; to: string; subject: string; note: string | null; body: string; url: string;
}): string {
  const head = p.approved
    ? [`${p.reviewer} approved your email to ${p.to}. It has been sent.`]
    : [`${p.reviewer} sent back your email to ${p.to}. It was not sent.`, ...(p.note ? ["", `Their note: ${p.note}`] : [])];
  return [
    ...head,
    "",
    `Subject: ${p.subject || "(no subject)"}`,
    "",
    ...(p.approved ? [] : [p.body, ""]),
    `Open it: ${p.url}`,
    "",
    "--",
    "Replies to this email go nowhere. Use the app instead.",
  ].join("\n");
}
