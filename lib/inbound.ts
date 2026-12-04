import type { SupabaseClient } from "@supabase/supabase-js";
import { chooseThread, isAutoReply, isOptOut, referencedIds } from "./threading.ts";

// The fields we use from Resend's received-email object (resend.emails.receiving.get).
export type ReceivedEmail = {
  id: string;
  from: string;
  to: string[];
  cc: string[] | null;
  received_for: string[];
  subject: string;
  html: string | null;
  text: string | null;
  headers: Record<string, string> | null;
  message_id: string;
  attachments: { id: string; filename: string | null; size: number; content_type: string }[];
};

export type IngestResult =
  | { skipped: "not_for_outreach" | "duplicate" }
  | { threadId: string; messageId: string; newThread: boolean; autoReply: boolean };

const bare = (addr: string) => (addr.match(/<([^>]+)>/)?.[1] ?? addr).trim().toLowerCase();
const angle = (id: string) => (id.startsWith("<") ? id : `<${id}>`);

// Saves one inbound email: contact, thread, message. Safe to call twice for the same email.
export async function ingest(db: SupabaseClient, email: ReceivedEmail, outreachAddr: string): Promise<IngestResult> {
  // Mail to notify@ or any other address on the domain is dropped, so replies to notifications can't loop.
  const recipients = [...email.to, ...(email.cc ?? []), ...email.received_for].map(bare);
  if (!recipients.includes(outreachAddr.toLowerCase())) return { skipped: "not_for_outreach" };

  const { data: seen } = await db.from("messages").select("id").eq("resend_email_id", email.id).maybeSingle();
  if (seen) return { skipped: "duplicate" };

  const from = bare(email.from);
  await db.from("contacts").upsert({ email: from }, { onConflict: "email", ignoreDuplicates: true });
  const { data: contact, error: cErr } = await db.from("contacts").select("id, stage").eq("email", from).single();
  if (cErr) throw cErr;

  const refs = referencedIds(email.headers);
  const [{ data: refRows }, { data: open }] = await Promise.all([
    refs.length
      ? db.from("messages").select("thread_id, message_id_header").in("message_id_header", refs)
      : Promise.resolve({ data: [] as { thread_id: string; message_id_header: string }[] }),
    db.from("threads").select("id, subject").eq("contact_id", contact.id).neq("status", "done"),
  ]);

  let threadId = chooseThread(
    { refs, subject: email.subject },
    {
      threadByMessageId: new Map((refRows ?? []).map((r) => [r.message_id_header, r.thread_id])),
      openThreadsForContact: open ?? [],
    },
  );
  const newThread = !threadId;
  if (!threadId) {
    const { data, error } = await db.from("threads").insert({ contact_id: contact.id, subject: email.subject }).select("id").single();
    if (error) throw error;
    threadId = data.id as string;
  }

  const { data: msg, error: mErr } = await db
    .from("messages")
    .insert({
      thread_id: threadId,
      direction: "in",
      resend_email_id: email.id,
      message_id_header: email.message_id ? angle(email.message_id) : null,
      in_reply_to: refs[0] ?? null,
      from_addr: email.from,
      to_addrs: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: email.attachments.map(({ id, filename, size, content_type }) => ({ id, filename, size, content_type })),
    })
    .select("id")
    .single();
  if (mErr?.code === "23505") return { skipped: "duplicate" }; // webhook retry raced us
  if (mErr) throw mErr;

  await db.from("threads").update({ status: "open", last_message_at: new Date().toISOString() }).eq("id", threadId);

  const contactPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (isOptOut(email.text)) contactPatch.opted_out = true;
  if (contact.stage === "new" || contact.stage === "contacted") contactPatch.stage = "replied";
  await db.from("contacts").update(contactPatch).eq("id", contact.id);

  return { threadId, messageId: msg.id as string, newThread, autoReply: isAutoReply(email.headers) };
}
