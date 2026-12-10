import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Member } from "./auth.ts";
import { resend } from "./resend.ts";
import { normalizeNewlines, replySubject, textToHtml, threadingHeaders, withFooter } from "./compose.ts";
import { notifyApprovers, notifyAuthor, notifySent } from "./notify.ts";
import { scanOutgoing } from "./scan.ts";
import { decide, type ScanResult } from "./scan-rules.ts";
import { supabaseAdmin } from "./supabase/server.ts";

export type SendInput =
  | { kind: "reply"; threadId: string; body: string }
  | { kind: "new"; to: string; orgName: string | null; subject: string; body: string };

type Fail = { ok: false; error: string; scan?: ScanResult; needs?: "confirm" | "admin"; confirmToken?: string };
export type SendResult =
  | { ok: true; queued: false; threadId: string }
  | { ok: true; queued: true; threadId: string | null } // waiting for an admin
  | Fail;

// "Send anyway" only counts for the exact text that was scanned and shown; any edit needs a new confirmation.
const contentToken = (subject: string, body: string) =>
  createHash("sha256").update(`${subject}\n${body}`).digest("hex").slice(0, 32);

// A checked email, ready to scan and send. contact.id is null for a brand-new contact:
// that row is only created once Resend accepts the email.
type Draft = {
  contact: { id: string | null; email: string; stage: string; opted_out: boolean; org_name: string | null };
  threadId: string | null;
  orgName: string | null;
  subject: string;
  body: string;
  priorIds: string[];
};

// Sends one email as the signed-in member and records it, or queues it if an admin has to approve
// their emails. `db` is the member's own client, so RLS applies to every read and write.
// Every email is scanned first (lib/scan.ts); `confirmToken` is the sender's "send anyway" for the text they saw.
export async function sendOutbound(
  db: SupabaseClient,
  me: Member,
  input: SendInput,
  opts: { confirmToken?: string } = {},
): Promise<SendResult> {
  const p = await prepare(db, input);
  if (!p.ok) return p;
  const d = p.draft;

  const scan = await scanOutgoing({ subject: d.subject, body: d.body, to: d.contact.email });
  const token = contentToken(d.subject, d.body);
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

  if (me.role !== "admin" && me.needs_approval) return queue(me, d, scan);
  return deliver(db, d, { sentBy: me.id, senderName: me.name || me.email, approvedBy: null, scan, overrideBy: decision.override ? me.id : null });
}

// An approval holds its claim this long. Past it, the attempt is assumed to have died mid-send and another may take
// over; that's safe because Resend keeps the idempotency key for 24 hours, so the email still goes out once.
const CLAIM_MS = 2 * 60 * 1000;

// An admin approves a queued email. It's sent with the author as sender and the admin as approver, then
// removed from the outbox. `db` is the admin's own client. A failure is saved on the draft for the page to show.
export async function approveQueued(db: SupabaseClient, admin: Member, outboxId: string): Promise<void> {
  // One atomic claim: while it's 'sending', send back / withdraw (pending-only) and other approvals leave it alone.
  const stale = new Date(Date.now() - CLAIM_MS).toISOString();
  const { data: q } = await db
    .from("outbox")
    .update({ status: "sending", claimed_at: new Date().toISOString(), error: null })
    .eq("id", outboxId)
    .or(`status.eq.pending,and(status.eq.sending,claimed_at.lt."${stale}")`)
    .select("id, author_id, thread_id, to_addr, org_name, subject, body, scan, author:members!outbox_author_id_fkey(name, email)")
    .maybeSingle();
  if (!q) return; // already sent, being sent, withdrawn or sent back

  // Checked again now: the contact may have opted out, or the thread been hidden, since it was written.
  const p = await prepare(
    db,
    q.thread_id
      ? { kind: "reply", threadId: q.thread_id, body: q.body }
      : { kind: "new", to: q.to_addr, orgName: q.org_name, subject: q.subject, body: q.body },
  );
  const scan = q.scan as ScanResult;
  const author = q.author as unknown as { name: string | null; email: string };
  const res = p.ok
    ? await deliver(
        db,
        p.draft,
        { sentBy: q.author_id, senderName: author.name || author.email, approvedBy: admin.id, scan, overrideBy: scan.verdict === "ok" ? null : q.author_id },
        q.id,
      )
    : p;
  if (!res.ok) {
    await db.from("outbox").update({ status: "pending", claimed_at: null, error: res.error }).eq("id", q.id);
    return;
  }

  await db.from("outbox").delete().eq("id", q.id);
  try {
    await notifyAuthor({
      author: { id: q.author_id, email: author.email }, approved: true, reviewer: admin.name || admin.email,
      to: q.to_addr, subject: q.subject, note: null, body: q.body, threadId: res.threadId,
    });
  } catch (e) {
    console.error(e); // the email went out; the author sees it in the thread
  }
}

// Loads and checks everything a send needs. `db` decides visibility: a thread the caller can't see is "not found".
async function prepare(db: SupabaseClient, input: SendInput): Promise<{ ok: true; draft: Draft } | Fail> {
  const body = normalizeNewlines(input.body).trim();
  if (!body) return { ok: false, error: "Write a message first." };

  let contact: Draft["contact"];
  let threadId: string | null = null;
  let subject: string;
  let priorIds: string[] = [];

  if (input.kind === "reply") {
    const { data: thread } = await db
      .from("threads")
      .select("id, subject, contacts(id, email, stage, opted_out, org_name)")
      .eq("id", input.threadId)
      .maybeSingle();
    if (!thread?.contacts) return { ok: false, error: "Thread not found." };
    contact = thread.contacts as unknown as Draft["contact"];
    threadId = thread.id;
    subject = replySubject(thread.subject);
    const { data: msgs } = await db
      .from("messages")
      .select("message_id_header")
      .eq("thread_id", thread.id)
      .order("created_at");
    priorIds = (msgs ?? []).map((m) => m.message_id_header as string | null).filter((m): m is string => !!m);
  } else {
    subject = input.subject.trim();
    if (!subject) return { ok: false, error: "Add a subject." };
    const email = input.to.trim().toLowerCase();
    const { data } = await db.from("contacts").select("id, email, stage, opted_out, org_name").eq("email", email).maybeSingle();
    contact = data ?? { id: null, email, stage: "new", opted_out: false, org_name: null };
  }

  if (contact.opted_out) return { ok: false, error: `${contact.email} opted out. Don't email them.` };
  return { ok: true, draft: { contact, threadId, orgName: input.kind === "new" ? input.orgName : null, subject, body, priorIds } };
}

// The service-role client writes the draft: members can't insert into outbox themselves
// (0005_send_approval.sql), so the scan stored with a draft is always the one this server ran.
async function queue(me: Member, d: Draft, scan: ScanResult): Promise<SendResult> {
  const { error } = await supabaseAdmin().from("outbox").insert({
    author_id: me.id,
    thread_id: d.threadId,
    to_addr: d.contact.email,
    org_name: d.orgName,
    subject: d.subject,
    body: d.body,
    scan,
  });
  if (error) return { ok: false, error: "Couldn't save it for approval. Try again." };
  try {
    await notifyApprovers({ author: me.name || me.email, to: d.contact.email, subject: d.subject });
  } catch (e) {
    console.error(e); // it's queued and listed under Approvals either way
  }
  return { ok: true, queued: true, threadId: d.threadId };
}

type Who = { sentBy: string; senderName: string; approvedBy: string | null; scan: ScanResult; overrideBy: string | null };
const DUPLICATE = "23505"; // Postgres unique_violation

// Sends a prepared email and records it. Nothing is saved unless Resend accepted it.
// `outboxId` (approvals only) makes approving twice, or two admins at once, harmless: Resend sends one email
// per idempotency key and returns the same id again, and the new thread reuses the outbox id, so a second
// attempt hits a duplicate key on the thread and the message instead of recording the email twice.
async function deliver(db: SupabaseClient, d: Draft, who: Who, outboxId?: string): Promise<SendResult> {
  const ownId = `<${outboxId ?? crypto.randomUUID()}@${process.env.MAIL_DOMAIN}>`;
  const text = withFooter(d.body, process.env.ORG_MAILING_ADDRESS!);

  const { data: sent, error: sendErr } = await resend.emails.send(
    {
      from: `TechShare <${process.env.OUTREACH_FROM}>`,
      to: [d.contact.email],
      subject: d.subject,
      text,
      html: textToHtml(text),
      headers: threadingHeaders(d.priorIds, ownId),
    },
    outboxId ? { idempotencyKey: `outbox/${outboxId}` } : undefined,
  );
  if (sendErr?.name === "concurrent_idempotent_requests") return { ok: false, error: "Another admin is sending this right now." };
  if (sendErr || !sent) return { ok: false, error: `Email not sent: ${sendErr?.message ?? "unknown error"}` };

  // From here the email is out. A failed save stops here and tells the sender, who can check the Resend log.
  const now = new Date().toISOString();
  const contact = { ...d.contact };
  let threadId = d.threadId;
  if (!contact.id) {
    const { data, error } = await db
      .from("contacts")
      .upsert({ email: contact.email, org_name: d.orgName }, { onConflict: "email" })
      .select("id")
      .single();
    if (error || !data) return { ok: false, error: "Email sent, but saving the contact failed. Check the Resend log." };
    contact.id = data.id as string;
  }
  if (!threadId) {
    const { data, error } = await db
      .from("threads")
      .insert({ id: outboxId, contact_id: contact.id, subject: d.subject, status: "waiting", last_message_at: now })
      .select("id")
      .single();
    if (outboxId && error?.code === DUPLICATE) threadId = outboxId; // recorded by an earlier attempt
    else if (error || !data) return { ok: false, error: "Email sent, but saving the thread failed. Check the Resend log." };
    else threadId = data.id as string;
  }

  const { error: msgErr } = await db.from("messages").insert({
    thread_id: threadId,
    direction: "out",
    resend_email_id: sent.id,
    message_id_header: ownId,
    in_reply_to: d.priorIds.at(-1) ?? null,
    from_addr: process.env.OUTREACH_FROM!,
    to_addrs: [contact.email],
    subject: d.subject,
    html: null, // ours is plain text; the view shows `text`
    text,
    sent_by: who.sentBy,
    approved_by: who.approvedBy,
    scan: who.scan,
    scan_override_by: who.overrideBy,
  });
  if (outboxId && msgErr?.code === DUPLICATE) return { ok: true, queued: false, threadId }; // same Resend id: already recorded
  if (msgErr) return { ok: false, error: "Email sent, but saving it failed. Check the Resend log." };

  await db.from("threads").update({ status: "waiting", last_message_at: now }).eq("id", threadId);
  // Best-effort pipeline touches; the email is already out and recorded.
  const contactPatch: Record<string, string> = {};
  if (contact.stage === "new") contactPatch.stage = "contacted";
  if (d.orgName && !contact.org_name) contactPatch.org_name = d.orgName; // compose to a known contact with no org yet
  if (Object.keys(contactPatch).length) await db.from("contacts").update({ ...contactPatch, updated_at: now }).eq("id", contact.id);

  try {
    await notifySent(threadId, { by: [who.sentBy, who.approvedBy], byName: who.senderName, to: contact.email, body: d.body });
  } catch (e) {
    console.error(e); // the email is out and recorded; a missed heads-up isn't worth failing the send
  }
  return { ok: true, queued: false, threadId };
}
