import type { SupabaseClient } from "@supabase/supabase-js";
import { resend } from "./resend.ts";
import { notificationText, pickRecipients, snippet, type NotifyMember } from "./notify-rules.ts";

type Row = { email: string; role: "admin" | "member"; active: boolean };

// Emails the people responsible for a thread about a new inbound message.
// `db` is the service-role client (called from the webhook, where there's no signed-in user).
export async function notifyNewMessage(
  db: SupabaseClient,
  msg: { threadId: string; from: string; subject: string; text: string | null; html: string | null },
): Promise<string[]> {
  const [{ data: thread }, { data: members }] = await Promise.all([
    db
      .from("threads")
      .select("thread_assignees(members(email, role, active)), contacts(owner:members(email, role, active))")
      .eq("id", msg.threadId)
      .single(),
    db.from("members").select("email, role, active"),
  ]);
  if (!thread) return [];

  const t = thread as unknown as {
    thread_assignees: { members: Row | null }[];
    contacts: { owner: Row | null } | null;
  };
  const to = pickRecipients({
    assignees: t.thread_assignees.map((a) => a.members).filter((x): x is NotifyMember => !!x),
    owner: t.contacts?.owner ?? null,
    allMembers: (members ?? []) as NotifyMember[],
  });
  if (!to.length) return [];

  const { error } = await resend.emails.send({
    from: `TechShare Inbox <notify@${process.env.MAIL_DOMAIN}>`,
    to,
    subject: `New reply: ${msg.subject || "(no subject)"}`,
    text: notificationText({
      from: msg.from,
      subject: msg.subject,
      snippet: snippet(msg.text, msg.html),
      url: `${process.env.APP_URL}/threads/${msg.threadId}`,
    }),
  });
  if (error) throw new Error(`notification failed: ${error.message}`);
  return to;
}
