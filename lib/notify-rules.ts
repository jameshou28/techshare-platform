// Pure rules for new-message notifications. No I/O, so node --test runs them directly.

export type NotifyMember = { email: string; role: "admin" | "member"; active: boolean };

// Assignees first; if none, the contact's owner; if none, every admin, so a new conversation always reaches someone.
// Deactivated members are never emailed.
export function pickRecipients(input: {
  assignees: NotifyMember[];
  owner: NotifyMember | null;
  allMembers: NotifyMember[];
}): string[] {
  const active = (ms: NotifyMember[]) => ms.filter((m) => m.active).map((m) => m.email);
  const fromAssignees = active(input.assignees);
  if (fromAssignees.length) return [...new Set(fromAssignees)];
  if (input.owner?.active) return [input.owner.email];
  return [...new Set(active(input.allMembers.filter((m) => m.role === "admin")))];
}

// First ~200 characters of the message as plain text. HTML-only emails get their tags stripped;
// the result only ever goes into a plain-text email, never into HTML.
export function snippet(text: string | null, html: string | null, max = 200): string {
  const raw = text ?? (html ?? "").replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  const flat = raw.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

export function notificationText(p: { from: string; subject: string; snippet: string; url: string }): string {
  return [
    `New reply from ${p.from}`,
    `Subject: ${p.subject || "(no subject)"}`,
    "",
    p.snippet,
    "",
    `Open the thread: ${p.url}`,
    "",
    "--",
    "You're getting this because you're responsible for this thread in TechShare Outreach.",
    "Replies to this email go nowhere. Reply from the app instead.",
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
