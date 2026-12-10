import type { SupabaseClient } from "@supabase/supabase-js";
import { resend } from "./resend.ts";
import { approvalRequestText, notificationText, pickRecipients, reviewResultText, snippet, type NotifyMember } from "./notify-rules.ts";

type Row = NotifyMember & { id: string };

// Emails the people responsible for a thread about a new inbound message.
// `db` is the service-role client (called from the webhook, where there's no signed-in user).
export async function notifyNewMessage(
  db: SupabaseClient,
  msg: { threadId: string; from: string; subject: string; text: string | null; html: string | null },
): Promise<string[]> {
  const [{ data: thread }, { data: members }, { data: viewers }] = await Promise.all([
    db
      .from("threads")
      .select("thread_assignees(members(id, email, role, active)), contacts(owner:members(id, email, role, active))")
      .eq("id", msg.threadId)
      .single(),
    db.from("members").select("id, email, role, active"),
    db.rpc("thread_viewers", { t: msg.threadId }),
  ]);
  if (!thread) return [];
  // Restricted labels can hide a thread from some members: never email them about it.
  const canSee = new Set((viewers ?? []) as string[]);
  const visible = (m: Row | null | undefined): m is Row => !!m && canSee.has(m.id);

  const t = thread as unknown as {
    thread_assignees: { members: Row | null }[];
    contacts: { owner: Row | null } | null;
  };
  const to = pickRecipients({
    assignees: t.thread_assignees.map((a) => a.members).filter(visible),
    owner: visible(t.contacts?.owner) ? t.contacts!.owner : null,
    allMembers: ((members ?? []) as Row[]).filter(visible),
  });
  if (!to.length) return [];

  await sendNotice(to, `New reply: ${msg.subject || "(no subject)"}`, notificationText({
    from: msg.from,
    subject: msg.subject,
    snippet: snippet(msg.text, msg.html),
    url: `${process.env.APP_URL}/threads/${msg.threadId}`,
  }));
  return to;
}

// Emails every active admin that a member's email is waiting for approval.
export async function notifyApprovers(db: SupabaseClient, p: { author: string; to: string; subject: string }): Promise<void> {
  const { data: admins } = await db.from("members").select("email").eq("role", "admin").eq("active", true);
  const to = (admins ?? []).map((a) => a.email as string);
  if (!to.length) return;
  await sendNotice(to, `Approval needed: ${p.subject || "(no subject)"}`, approvalRequestText({ ...p, url: `${process.env.APP_URL}/outbox` }));
}

// Tells the author what an admin decided about their email.
export async function notifyAuthor(p: {
  authorEmail: string; approved: boolean; reviewer: string; to: string; subject: string; note: string | null; body: string; threadId: string | null;
}): Promise<void> {
  const url = `${process.env.APP_URL}${p.approved && p.threadId ? `/threads/${p.threadId}` : "/outbox"}`;
  await sendNotice(
    [p.authorEmail],
    `${p.approved ? "Sent" : "Sent back"}: ${p.subject || "(no subject)"}`,
    reviewResultText({ ...p, url }),
  );
}

async function sendNotice(to: string[], subject: string, text: string): Promise<void> {
  const { error } = await resend.emails.send({ from: `TechShare Inbox <notify@${process.env.MAIL_DOMAIN}>`, to, subject, text });
  if (error) throw new Error(`notification failed: ${error.message}`);
}
