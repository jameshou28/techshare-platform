import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resend } from "./resend.ts";
import { normalizeNewlines, replySubject, textToHtml, threadingHeaders, withFooter } from "./compose.ts";
import { scanOutgoing } from "./scan.ts";
import { decide, type ScanResult } from "./scan-rules.ts";

export type SendInput =
  | { kind: "reply"; threadId: string; body: string }
  | { kind: "new"; to: string; orgName: string | null; subject: string; body: string };

export type SendResult =
  | { ok: true; threadId: string }
  | { ok: false; error: string; scan?: ScanResult; needs?: "confirm" | "admin"; confirmToken?: string };

// "Send anyway" only counts for the exact text that was scanned and shown; any edit needs a new confirmation.
const contentToken = (subject: string, body: string) =>
  createHash("sha256").update(`${subject}\n${body}`).digest("hex").slice(0, 32);

// Sends one email as the signed-in member and records it. `db` is the member's own
// client, so RLS applies to every write. Nothing is saved unless Resend accepted the email.
// Every send is scanned first (lib/scan.ts); `confirmToken` is the sender's "send anyway" for the text they saw.
export async function sendOutbound(
  db: SupabaseClient,
  me: { id: string; role: "admin" | "member" },
  input: SendInput,
  opts: { confirmToken?: string } = {},
): Promise<SendResult> {
  const memberId = me.id;
  const body = normalizeNewlines(input.body).trim();
  if (!body) return { ok: false, error: "Write a message first." };

  // id is null for a brand-new contact; the row is only created once Resend accepts the email.
  let contact: { id: string | null; email: string; stage: string; opted_out: boolean };
  let threadId: string | null = null;
  let subject: string;
  let priorIds: string[] = [];

  if (input.kind === "reply") {
    const { data: thread } = await db
      .from("threads")
      .select("id, subject, contacts(id, email, stage, opted_out)")
      .eq("id", input.threadId)
      .maybeSingle();
    if (!thread?.contacts) return { ok: false, error: "Thread not found." };
    contact = thread.contacts as unknown as typeof contact;
    threadId = thread.id;
    subject = replySubject(thread.subject);
    const { data: msgs } = await db
      .from("messages")
      .select("message_id_header")
      .eq("thread_id", thread.id)
      .order("created_at");
    priorIds = (msgs ?? []).map((m) => m.message_id_header as string);
  } else {
    subject = input.subject.trim();
    if (!subject) return { ok: false, error: "Add a subject." };
    const email = input.to.trim().toLowerCase();
    const { data } = await db.from("contacts").select("id, email, stage, opted_out").eq("email", email).maybeSingle();
    contact = data ?? { id: null, email, stage: "new", opted_out: false };
  }

  if (contact.opted_out) return { ok: false, error: `${contact.email} opted out. Don't email them.` };

  const scan = await scanOutgoing({ subject, body, to: contact.email });
  const token = contentToken(subject, body);
  const decision = decide(scan.verdict, { confirmed: opts.confirmToken === token, isAdmin: me.role === "admin" });
  if (!decision.send) {
    const error =
      decision.needs === "admin"
        ? "Blocked by the safety scan. Only an admin can send this."
        : scan.verdict === "block"
          ? "Blocked by the safety scan. As an admin you can override it."
          : "The safety scan flagged this email. Check it before sending.";
    return { ok: false, error, scan, needs: decision.needs, confirmToken: token };
  }

  const domain = process.env.MAIL_DOMAIN!;
  const ownId = `<${crypto.randomUUID()}@${domain}>`;
  const text = withFooter(body, process.env.ORG_MAILING_ADDRESS!);

  const { data: sent, error: sendErr } = await resend.emails.send({
    from: `TechShare <${process.env.OUTREACH_FROM}>`,
    to: [contact.email],
    subject,
    text,
    html: textToHtml(text),
    headers: threadingHeaders(priorIds, ownId),
  });
  if (sendErr || !sent) return { ok: false, error: `Email not sent: ${sendErr?.message ?? "unknown error"}` };

  // From here the email is out; record it even if one step fails, and surface what failed.
  const now = new Date().toISOString();
  if (!contact.id && input.kind === "new") {
    const { data, error } = await db
      .from("contacts")
      .upsert({ email: contact.email, org_name: input.orgName }, { onConflict: "email" })
      .select("id")
      .single();
    if (error || !data) return { ok: false, error: "Email sent, but saving the contact failed. Check the Resend log." };
    contact.id = data.id as string;
  }
  if (!threadId) {
    const { data, error } = await db
      .from("threads")
      .insert({ contact_id: contact.id, subject, status: "waiting", last_message_at: now })
      .select("id")
      .single();
    if (error || !data) return { ok: false, error: "Email sent, but saving the thread failed. Check the Resend log." };
    threadId = data.id as string;
  }

  const { error: msgErr } = await db.from("messages").insert({
    thread_id: threadId,
    direction: "out",
    resend_email_id: sent.id,
    message_id_header: ownId,
    in_reply_to: priorIds.at(-1) ?? null,
    from_addr: process.env.OUTREACH_FROM!,
    to_addrs: [contact.email],
    subject,
    html: null, // ours is plain text; the view shows `text`
    text,
    sent_by: memberId,
    scan,
    scan_override_by: decision.override ? memberId : null,
  });
  if (msgErr) return { ok: false, error: "Email sent, but saving it failed. Check the Resend log." };

  await db.from("threads").update({ status: "waiting", last_message_at: now }).eq("id", threadId);
  if (contact.stage === "new") await db.from("contacts").update({ stage: "contacted", updated_at: now }).eq("id", contact.id);

  return { ok: true, threadId };
}
