import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { threadingHeaders } from "./compose.ts";
import { mailDomain } from "./alias.ts";
import { resend } from "./resend.ts";
import { supabaseAdmin } from "./supabase/server.ts";
import {
  accessRequestText, approvalRequestText, confirmAddressText, pickRecipients, reviewResultText, snippet, threadSubject, updateText, welcomeText,
  type NotifyMember,
} from "./notify-rules.ts";

// Emails to members about what happens in the app. Everything here runs as the service role: personal
// addresses (notify_prefs) and the notification log are server-only.

type Recipient = { id: string; email: string };

// Notifications are best-effort: this runs them after the response is sent, so a slow or failing
// one never delays or fails the save that triggered it. Failures are only logged.
export function notifyLater(send: () => Promise<unknown>): void {
  after(() => send().catch((e) => console.error("notification failed:", e)));
}
const from = () => `TechShare Outreach <notify@${mailDomain()}>`;
const threadUrl = (id: string) => `${process.env.APP_URL}/threads/${id}`;

// New mail from outside (webhook): the thread's assignees, else its group, else the contact's owner, else every admin.
// The preview is the message's stored snippet, the same one the inbox shows.
export async function notifyNewMessage(
  db: SupabaseClient,
  msg: { threadId: string; messageId: string; from: string },
): Promise<string[]> {
  const [people, { data: saved }] = await Promise.all([
    threadPeople(db, msg.threadId),
    db.from("messages").select("snippet").eq("id", msg.messageId).maybeSingle(),
  ]);
  if (!people) return [];
  return notifyMembers(db, pickRecipients({ ...people, fromOutside: true }), {
    threadId: msg.threadId,
    text: updateText({ headline: `New reply from ${msg.from}`, snippet: (saved?.snippet as string | null) ?? "", url: threadUrl(msg.threadId) }),
  });
}

// A teammate emailed the contact: tell the thread's people, except whoever wrote or approved it.
export async function notifySent(threadId: string, p: { by: (string | null)[]; byName: string; to: string; body: string }): Promise<string[]> {
  const db = supabaseAdmin();
  const people = await threadPeople(db, threadId);
  if (!people) return [];
  return notifyMembers(db, pickRecipients({ ...people, exclude: p.by }), {
    threadId,
    text: updateText({ headline: `${p.byName} emailed ${p.to}`, snippet: snippet(p.body), url: threadUrl(threadId) }),
  });
}

// Members were added to a thread: tell each of them, unless they added themselves.
export async function notifyAssigned(threadId: string, memberIds: string[], by: { id: string; name: string }): Promise<string[]> {
  const db = supabaseAdmin();
  const people = await threadPeople(db, threadId);
  if (!people) return [];
  const to = people.allMembers.filter((m) => m.active && memberIds.includes(m.id) && m.id !== by.id);
  return notifyMembers(db, to, {
    threadId,
    text: updateText({ headline: `${by.name} assigned you to this conversation.`, url: threadUrl(threadId) }),
  });
}

// A member's email is waiting for approval: tell every active admin. Its own email, not part of the
// thread's conversation, so "Approval needed" shows in the subject line.
export async function notifyApprovers(p: { author: string; to: string; subject: string }): Promise<string[]> {
  const db = supabaseAdmin();
  const { data: admins } = await db.from("members").select("id, email").eq("role", "admin").eq("active", true);
  return notifyMembers(db, admins ?? [], {
    threadId: null,
    subject: `Approval needed: ${p.subject || "(no subject)"}`,
    text: approvalRequestText({ ...p, url: `${process.env.APP_URL}/outbox` }),
  });
}

// Tells the author what an admin decided about their email.
export async function notifyAuthor(p: {
  author: Recipient; approved: boolean; reviewer: string; to: string; subject: string; note: string | null; body: string; threadId: string | null;
}): Promise<string[]> {
  const url = `${process.env.APP_URL}${p.approved && p.threadId ? `/threads/${p.threadId}` : "/outbox"}`;
  return notifyMembers(supabaseAdmin(), [p.author], {
    threadId: p.threadId,
    subject: `${p.approved ? "Sent" : "Sent back"}: ${p.subject || "(no subject)"}`,
    text: reviewResultText({ ...p, url }),
  });
}

// The link that confirms a personal notification address. Goes only to the new address.
// Someone asked to join: tell every active admin, as its own email (not part of any thread).
export async function notifyAccessRequest(p: { name: string; email: string; note: string | null }): Promise<string[]> {
  const db = supabaseAdmin();
  const { data: admins } = await db.from("members").select("id, email").eq("role", "admin").eq("active", true);
  return notifyMembers(db, admins ?? [], {
    threadId: null,
    subject: `Join request: ${p.name}`,
    text: accessRequestText({ ...p, url: `${process.env.APP_URL}/admin/members` }),
  });
}

// An approved request: tell the person they can sign in now.
export async function sendWelcome(to: string, name: string, address: string | null): Promise<void> {
  const { error } = await resend.emails.send({
    from: from(),
    to: [to],
    subject: "You're in: TechShare Outreach",
    text: welcomeText({ name, url: `${process.env.APP_URL}/login`, address }),
  });
  if (error) throw new Error(`welcome email failed: ${error.message}`);
}

export async function sendConfirmation(to: string, name: string, url: string): Promise<void> {
  const { error } = await resend.emails.send({
    from: from(),
    to: [to],
    subject: "Confirm your TechShare Outreach notification address",
    text: confirmAddressText({ name, url }),
  });
  if (error) throw new Error(`confirmation email failed: ${error.message}`);
}

// The people responsible for a thread, limited to members who can see it (restricted labels hide some threads).
async function threadPeople(db: SupabaseClient, threadId: string) {
  const [{ data: thread }, { data: members }, { data: viewers }] = await Promise.all([
    db
      .from("threads")
      .select("thread_assignees(members(id, email, role, active)), contacts(owner:members(id, email, role, active)), thread_labels(labels(alias, label_access(members(id, email, role, active))))")
      .eq("id", threadId)
      .maybeSingle(),
    db.from("members").select("id, email, role, active"),
    db.rpc("thread_viewers", { t: threadId }),
  ]);
  if (!thread) return null;
  const canSee = new Set((viewers ?? []) as string[]);
  const visible = (m: NotifyMember | null | undefined): m is NotifyMember => !!m && canSee.has(m.id);
  const t = thread as unknown as {
    thread_assignees: { members: NotifyMember | null }[];
    contacts: { owner: NotifyMember | null } | null;
    thread_labels: { labels: { alias: string | null; label_access: { members: NotifyMember | null }[] } | null }[];
  };
  const owner = t.contacts?.owner;
  return {
    assignees: t.thread_assignees.map((a) => a.members).filter(visible),
    // A label with an address is a group (0015_group_addresses.sql); its access list is the group's members.
    group: t.thread_labels.flatMap((l) => (l.labels?.alias ? l.labels.label_access.map((a) => a.members) : [])).filter(visible),
    owner: visible(owner) ? owner : null,
    allMembers: ((members ?? []) as NotifyMember[]).filter(visible),
  };
}

// Emails each member separately, to their confirmed personal address if they set one, else their sign-in email
// (separate emails, so nobody sees a teammate's personal address). With a thread, every email has that thread's
// subject and replies to the notifications the member already got about it (In-Reply-To / References), so
// their mail app shows one conversation per thread. `subject` is only used when there's no thread.
// ponytail: one batch call, max 100 recipients; chunk it if the team ever outgrows that.
async function notifyMembers(
  db: SupabaseClient,
  to: Recipient[],
  n: { threadId: string | null; subject?: string; text: string },
): Promise<string[]> {
  if (!to.length) return [];
  const ids = to.map((m) => m.id);
  const [{ data: prefs }, { data: earlier }, { data: thread }] = await Promise.all([
    db.from("notify_prefs").select("member_id, email").in("member_id", ids).not("email", "is", null),
    n.threadId
      ? db.from("notifications").select("member_id, message_id").eq("thread_id", n.threadId).in("member_id", ids).order("created_at")
      : Promise.resolve({ data: [] as { member_id: string; message_id: string }[] }),
    n.threadId ? db.from("threads").select("subject").eq("id", n.threadId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const address = new Map((prefs ?? []).map((p) => [p.member_id as string, p.email as string]));
  const subject = thread ? threadSubject(thread.subject as string) : (n.subject ?? "TechShare Outreach");

  const outgoing = to.map((m) => {
    const messageId = `<notify-${randomUUID()}@${mailDomain()}>`;
    const prior = (earlier ?? []).filter((e) => e.member_id === m.id).map((e) => e.message_id as string);
    return { memberId: m.id, messageId, to: address.get(m.id) ?? m.email, headers: threadingHeaders(prior, messageId) };
  });
  // permissive: one address Resend rejects (say, a typo'd personal address) doesn't drop everyone else's email
  const { data: res, error } = await resend.batch.send(
    outgoing.map((o) => ({ from: from(), to: [o.to], subject, text: n.text, headers: o.headers })),
    { batchValidation: "permissive" },
  );
  if (error) throw new Error(`notification failed: ${error.message}`);
  const rejected = new Set((res?.errors ?? []).map((e) => e.index));
  for (const e of res?.errors ?? []) console.error(`notification to ${outgoing[e.index]?.to} rejected: ${e.message}`);
  const delivered = outgoing.filter((_, i) => !rejected.has(i));

  if (n.threadId && delivered.length) {
    const { error: logErr } = await db
      .from("notifications")
      .insert(delivered.map((o) => ({ thread_id: n.threadId, member_id: o.memberId, message_id: o.messageId })));
    if (logErr) console.error("notification sent but not logged; the next one starts a new conversation:", logErr);
  }
  return delivered.map((o) => o.to);
}
