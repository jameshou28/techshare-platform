// Pure rules for notifications. No I/O, so node --test runs them directly.
import { createHash } from "node:crypto";
import { CONFIRM_LINK_HOURS } from "./enums.ts";

export type NotifyMember = { id: string; email: string; role: "admin" | "member"; active: boolean };

// Who hears about a thread: its assignees; if none, the contact's owner. New mail from outside (`fromOutside`) also
// goes to the group whose address it came to, before the contact's owner, and to every admin if there's nobody
// else, so a new conversation always reaches someone.
// Deactivated members, and whoever caused the update (`exclude`), are never emailed.
export function pickRecipients<T extends NotifyMember>(input: {
  assignees: T[];
  owner: T | null;
  allMembers: T[];
  group?: T[];
  fromOutside?: boolean;
  exclude?: (string | null)[];
}): T[] {
  const active = (ms: T[]) => [...new Map(ms.filter((m) => m.active).map((m) => [m.id, m])).values()];
  const assignees = active(input.assignees);
  const owner = input.owner?.active ? [input.owner] : [];
  const group = input.fromOutside ? active(input.group ?? []) : [];
  const admins = input.fromOutside ? active(input.allMembers.filter((m) => m.role === "admin")) : [];
  const picked = [assignees, group, owner, admins].find((l) => l.length) ?? [];
  return picked.filter((m) => !input.exclude?.includes(m.id));
}

// Every notification about a thread has the same subject: mail apps only keep one conversation when it matches.
export const threadSubject = (subject: string) => `[TechShare] ${subject.trim() || "(no subject)"}`;

// Tokens in confirmation links are stored hashed, so a database read can't confirm someone else's address.
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

// First ~200 characters of a plain-text body (what a teammate wrote). Inbound mail uses the stored
// messages.snippet instead (0004_message_snippet.sql), which already handles HTML-only emails.
export function snippet(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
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
    "You're getting this because this thread is yours in TechShare Outreach.",
    "Replying here won't reach anyone, so reply in the app.",
  ].join("\n");
}

export function confirmAddressText(p: { name: string; url: string }): string {
  return [
    `${p.name} asked for TechShare Outreach notifications to be sent to this address.`,
    "",
    `Confirm it: ${p.url}`,
    "",
    `The link works for ${CONFIRM_LINK_HOURS} hours. If this wasn't you, ignore this email and nothing changes.`,
  ].join("\n");
}

// To admins when a member's email is waiting for them.
export function approvalRequestText(p: { author: string; to: string; subject: string; url: string }): string {
  return [
    `${p.author} has an email waiting for your OK.`,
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
    ? [`${p.reviewer} approved your email to ${p.to}, and it's been sent.`]
    : [`${p.reviewer} sent back your email to ${p.to} without sending it.`, ...(p.note ? ["", `Their note: ${p.note}`] : [])];
  return [
    ...head,
    "",
    `Subject: ${p.subject || "(no subject)"}`,
    "",
    ...(p.approved ? [] : [p.body, ""]),
    `Open it: ${p.url}`,
    "",
    "--",
    "Replying here won't reach anyone, so use the app.",
  ].join("\n");
}

// To admins: someone asked to join from the login page.
export function accessRequestText(p: { name: string; email: string; note: string | null; url: string }): string {
  return [
    `${p.name} (${p.email}) wants to join TechShare Outreach.`,
    ...(p.note ? ["", `Their note: ${p.note}`] : []),
    "",
    `Approve or reject: ${p.url}`,
    "",
    "--",
    "You're getting this because you're a TechShare Outreach admin.",
  ].join("\n");
}

// To the person once an admin lets them in.
export function welcomeText(p: { name: string; url: string; address?: string | null }): string {
  return [
    `Hi ${p.name},`,
    "",
    "You're in. An admin approved your request to join TechShare Outreach, the shared inbox for TechShare's outreach team.",
    "",
    ...(p.address ? [`Your TechShare email is ${p.address}. Emails you start go out from it, and replies come back to the inbox.`, ""] : []),
    `Sign in with this email address: ${p.url}`,
  ].join("\n");
}
