import type { SupabaseClient } from "@supabase/supabase-js";
import type { Member } from "./auth.ts";
import { resend } from "./resend.ts";
import { buildEmail, fromHeader, normalizeNewlines, replySubject, threadingHeaders } from "./compose.ts";
import { notifyApprovers, notifyAuthor, notifyLater, notifySent } from "./notify.ts";
import { scanOutgoing } from "./scan.ts";
import { decide, type ScanResult } from "./scan-rules.ts";
import { check, supabaseAdmin } from "./supabase/server.ts";
import { DUPLICATE } from "./enums.ts";
import { tokenHash } from "./notify-rules.ts";
import { bareAddress } from "./threading.ts";

// OUTREACH_FROM may be "outreach@…" or "Name <outreach@…>"; the display name is set here.
export const outreachAddress = () => bareAddress(process.env.OUTREACH_FROM!);
// Members' addresses share the outreach address's domain. "" when unset (preview builds prerender pages without it).
export const mailDomain = () => process.env.MAIL_DOMAIN ?? "";
export const aliasAddress = (alias: string) => `${alias}@${mailDomain()}`;

export type SendInput =
  | { kind: "reply"; threadId: string; body: string }
  | { kind: "new"; to: string; orgName: string | null; subject: string; body: string };

// sent: the email went out even though something after it failed, so it must not be offered again.
// existing: a new conversation to someone the team has already emailed (see sendOutbound).
type Fail = {
  ok: false; error: string; scan?: ScanResult; needs?: "confirm" | "admin" | "existing"; confirmToken?: string; sent?: boolean;
  existing?: { threadId: string | null; subject: string; lastMessageAt: string };
};
// Why an email is waiting for an admin: the member's approval setting, an agent's first email, or a scan flag.
export type QueueReason = "approval" | "agent_first" | "flagged";
export type SendResult =
  | { ok: true; queued: false; threadId: string }
  | { ok: true; queued: true; threadId: string | null; reason: QueueReason } // waiting for an admin
  | Fail;

// An AI agent sending through a member's token (/api/mcp). Its emails aren't confirmed by a person, so a scan flag
// sends them to an admin instead of asking, and so does its first email until an admin has approved one.
export type AgentSender = { tokenId: string; trusted: boolean };

// "Send anyway" only counts for the exact text that was scanned and shown; any edit needs a new confirmation.
const contentToken = (subject: string, body: string) => tokenHash(`${subject}\n${body}`).slice(0, 32);

// A checked email, ready to scan and send. contact.id is null for a brand-new contact:
// that row is only created once Resend accepts the email.
type Draft = {
  contact: { id: string | null; email: string; stage: string; opted_out: boolean; org_name: string | null };
  threadId: string | null;
  mailbox: string | null; // the thread's address (replies keep it); null = outreach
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
  opts: { confirmToken?: string; allowExisting?: boolean; agent?: AgentSender } = {},
): Promise<SendResult> {
  const p = await prepare(db, input);
  if (!p.ok) return p;
  const d = p.draft;
  if (input.kind === "new" && !opts.allowExisting) {
    const dup = await alreadyContacted(d.contact.email, db);
    if (dup) return dup;
  }

  const scan = await scanOutgoing({ subject: d.subject, body: d.body, to: d.contact.email });
  if (opts.agent) {
    const reason: QueueReason | null =
      scan.verdict !== "ok" ? "flagged" : me.role !== "admin" && me.needs_approval ? "approval" : !opts.agent.trusted ? "agent_first" : null;
    if (reason) return queue(me, d, scan, reason, opts.agent.tokenId);
    return deliver(d, { sentBy: me.id, senderName: me.name || me.email, alias: me.alias, approvedBy: null, scan, overrideBy: null });
  }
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

  if (me.role !== "admin" && me.needs_approval) return queue(me, d, scan, "approval");
  return deliver(d, { sentBy: me.id, senderName: me.name || me.email, alias: me.alias, approvedBy: null, scan, overrideBy: decision.override ? me.id : null });
}

// Before a new conversation: has the team already emailed this address, or is an email to it waiting for approval?
// Stops the same school getting cold-emailed twice. Looks at every thread, including ones a restricted label hides
// from the sender (service role), but only links to one the sender can see.
async function alreadyContacted(email: string, db: SupabaseClient): Promise<Fail | null> {
  const admin = supabaseAdmin();
  const { data: c } = await admin.from("contacts").select("id").eq("email", email).maybeSingle();
  if (c) {
    const { data: t } = await admin
      .from("threads").select("id, subject, last_message_at").eq("contact_id", c.id)
      .order("last_message_at", { ascending: false }).limit(1).maybeSingle();
    if (t) {
      const { data: visible } = await db.from("threads").select("id").eq("id", t.id).maybeSingle();
      return {
        ok: false, needs: "existing",
        error: `The team has already emailed ${email}. Reply in that conversation instead of starting a new one.`,
        existing: { threadId: visible ? t.id : null, subject: t.subject, lastMessageAt: t.last_message_at },
      };
    }
  }
  const { data: q } = await admin.from("outbox").select("subject, created_at").eq("to_addr", email).is("thread_id", null).limit(1).maybeSingle();
  return q
    ? { ok: false, needs: "existing", error: `An email to ${email} is already waiting for approval.`, existing: { threadId: null, subject: q.subject, lastMessageAt: q.created_at } }
    : null;
}

// An approval holds its claim this long. Past it, the attempt is assumed to have died mid-send and another may take
// over; that's safe because Resend keeps the idempotency key for 24 hours, so the email still goes out once.
const CLAIM_MS = 2 * 60 * 1000;

// An admin approves a queued email. It's sent exactly as reviewed (same recipient), with the author as sender and
// the admin as approver, then removed from the outbox. `db` is the admin's own client. A failure is saved on the
// draft for the page to show.
export async function approveQueued(db: SupabaseClient, admin: Member, outboxId: string): Promise<void> {
  // One atomic claim: while it's 'sending', send back / withdraw (pending-only) and other approvals leave it alone.
  const claimedAt = new Date().toISOString();
  const stale = new Date(Date.now() - CLAIM_MS).toISOString();
  const { data: q } = check(
    await db
      .from("outbox")
      .update({ status: "sending", claimed_at: claimedAt, error: null })
      .eq("id", outboxId)
      .or(`status.eq.pending,and(status.eq.sending,claimed_at.lt."${stale}")`)
      .select("id, author_id, thread_id, to_addr, org_name, subject, body, scan, token_id, author:members!outbox_author_id_fkey(name, email, alias, active)")
      .maybeSingle(),
  );
  if (!q) return; // already sent, being sent, withdrawn or sent back

  // Only this attempt may release its claim. A draft whose email already went out stays 'sending', so it
  // can't be sent back or withdrawn; retrying replays the same idempotency key.
  const release = async (error: string, sent = false) => {
    await db.from("outbox").update(sent ? { error } : { status: "pending", claimed_at: null, error }).eq("id", q.id).eq("claimed_at", claimedAt);
  };

  const author = q.author as unknown as { name: string | null; email: string; alias: string | null; active: boolean };
  if (!author.active) return release("The author's access was removed. Send it back instead.");
  if (q.thread_id) {
    const { data: canSee } = await db.rpc("member_can_see", { t: q.thread_id, m: q.author_id });
    if (!canSee) return release("The author can no longer see this thread. Send it back instead.");
  }

  // Checked again now: the contact may have opted out since it was written.
  const p = await prepare(
    db,
    q.thread_id
      ? { kind: "reply", threadId: q.thread_id, body: q.body }
      : { kind: "new", to: q.to_addr, orgName: q.org_name, subject: q.subject, body: q.body },
  );
  if (p.ok && p.draft.contact.email !== q.to_addr) {
    return release(`This thread's contact is now ${p.draft.contact.email}, not ${q.to_addr} as written. Send it back instead.`);
  }
  const scan = q.scan as ScanResult;
  const res = p.ok
    ? await deliver(
        p.draft,
        { sentBy: q.author_id, senderName: author.name || author.email, alias: author.alias, approvedBy: admin.id, scan, overrideBy: scan.verdict === "ok" ? null : q.author_id },
        q.id,
      )
    : p;
  if (!res.ok) return release(res.error, res.sent);

  check(await db.from("outbox").delete().eq("id", q.id));
  // An agent's email approved by a person: that agent may now send on its own (scan permitting).
  if (q.token_id) await supabaseAdmin().from("api_tokens").update({ trusted_at: new Date().toISOString() }).eq("id", q.token_id).is("trusted_at", null);
  notifyLater(() => notifyAuthor({
    author: { id: q.author_id, email: author.email }, approved: true, reviewer: admin.name || admin.email,
    to: q.to_addr, subject: q.subject, note: null, body: q.body, threadId: res.threadId,
  }));
}

// Loads and checks everything a send needs. `db` decides visibility: a thread the caller can't see is "not found".
async function prepare(db: SupabaseClient, input: SendInput): Promise<{ ok: true; draft: Draft } | Fail> {
  const body = normalizeNewlines(input.body).trim();
  if (!body) return { ok: false, error: "Write a message first." };

  let contact: Draft["contact"];
  let threadId: string | null = null;
  let mailbox: string | null = null;
  let subject: string;
  let priorIds: string[] = [];

  if (input.kind === "reply") {
    const { data: thread } = await db
      .from("threads")
      .select("id, subject, mailbox, contacts(id, email, stage, opted_out, org_name)")
      .eq("id", input.threadId)
      .maybeSingle();
    if (!thread?.contacts) return { ok: false, error: "Thread not found." };
    contact = thread.contacts as unknown as Draft["contact"];
    threadId = thread.id;
    mailbox = thread.mailbox;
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
  return { ok: true, draft: { contact, threadId, mailbox, orgName: input.kind === "new" ? input.orgName : null, subject, body, priorIds } };
}

// The service-role client writes the draft: members can't insert into outbox themselves
// (0005_send_approval.sql), so the scan stored with a draft is always the one this server ran.
async function queue(me: Member, d: Draft, scan: ScanResult, reason: QueueReason, tokenId?: string): Promise<SendResult> {
  const { error } = await supabaseAdmin().from("outbox").insert({
    author_id: me.id,
    thread_id: d.threadId,
    to_addr: d.contact.email,
    org_name: d.orgName,
    subject: d.subject,
    body: d.body,
    scan,
    token_id: tokenId ?? null,
  });
  if (error) return { ok: false, error: "Couldn't save it for approval. Try again." };
  notifyLater(() => notifyApprovers({ author: me.name || me.email, to: d.contact.email, subject: d.subject }));
  return { ok: true, queued: true, threadId: d.threadId, reason };
}

type Who = { sentBy: string; senderName: string; alias: string | null; approvedBy: string | null; scan: ScanResult; overrideBy: string | null };

// Sends a prepared email and records it. Nothing is saved unless Resend accepted it.
// Recording uses the service role: the caller's own client already decided visibility in prepare(), and
// members can't write messages, contacts or threads directly (0009_security_review.sql).
// `outboxId` (approvals only) makes approving twice, or two admins at once, harmless: Resend sends one email
// per idempotency key and returns the same id again, and the new thread reuses the outbox id, so a second
// attempt hits a duplicate key on the thread and the message instead of recording the email twice.
async function deliver(d: Draft, who: Who, outboxId?: string): Promise<SendResult> {
  // A reply keeps its thread's address; a new conversation starts on the sender's own, if they have one.
  const fromAddr = d.threadId ? (d.mailbox ?? outreachAddress()) : who.alias ? aliasAddress(who.alias) : outreachAddress();
  const ownId = `<${outboxId ?? crypto.randomUUID()}@${process.env.MAIL_DOMAIN}>`;
  const { text, html } = buildEmail({
    body: d.body, senderName: who.senderName, mailingAddress: process.env.ORG_MAILING_ADDRESS, assetBase: process.env.APP_URL!,
  });

  const { data: sent, error: sendErr } = await resend.emails.send(
    {
      from: fromHeader(fromAddr, who.senderName, fromAddr === outreachAddress()),
      to: [d.contact.email],
      subject: d.subject,
      text,
      html,
      headers: threadingHeaders(d.priorIds, ownId),
    },
    outboxId ? { idempotencyKey: `outbox/${outboxId}` } : undefined,
  );
  if (sendErr?.name === "concurrent_idempotent_requests") return { ok: false, error: "Another admin is sending this right now." };
  // Same key, different email (the thread changed between attempts): the first attempt already went out.
  if (sendErr?.name === "invalid_idempotent_request") {
    return { ok: false, sent: true, error: "This was already sent once. Check the Resend log before doing anything else." };
  }
  if (sendErr || !sent) return { ok: false, error: `Email not sent: ${sendErr?.message ?? "unknown error"}` };

  // From here the email is out. A failed save stops here and tells the sender, who can check the Resend log.
  const failed = (what: string): Fail => ({ ok: false, sent: true, error: `Email sent, but saving ${what} failed. Check the Resend log.` });
  const db = supabaseAdmin();
  const now = new Date().toISOString();
  const contact = { ...d.contact };
  let threadId = d.threadId;
  if (!contact.id) {
    // ignoreDuplicates: a contact created meanwhile keeps its own details
    const ins = await db.from("contacts").upsert({ email: contact.email, org_name: d.orgName }, { onConflict: "email", ignoreDuplicates: true });
    const { data } = ins.error ? { data: null } : await db.from("contacts").select("id").eq("email", contact.email).maybeSingle();
    if (!data) return failed("the contact");
    contact.id = data.id as string;
  }
  if (!threadId) {
    const { data, error } = await db
      .from("threads")
      .insert({ id: outboxId, contact_id: contact.id, subject: d.subject, status: "waiting", last_message_at: now, mailbox: fromAddr === outreachAddress() ? null : fromAddr })
      .select("id")
      .single();
    if (outboxId && error?.code === DUPLICATE) {
      // Recorded by an earlier attempt of this approval, so it must be the same contact's thread.
      const { data: earlier } = await db.from("threads").select("contact_id").eq("id", outboxId).maybeSingle();
      if (earlier?.contact_id !== contact.id) return failed("the thread");
      threadId = outboxId;
    } else if (error || !data) return failed("the thread");
    else threadId = data.id as string;
  }

  const { error: msgErr } = await db.from("messages").insert({
    thread_id: threadId,
    direction: "out",
    resend_email_id: sent.id,
    message_id_header: ownId,
    in_reply_to: d.priorIds.at(-1) ?? null,
    from_addr: fromAddr,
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
  if (msgErr) return failed("it");

  await db.from("threads").update({ status: "waiting", last_message_at: now }).eq("id", threadId);
  // Best-effort pipeline touches; the email is already out and recorded.
  const contactPatch: Record<string, string> = {};
  if (contact.stage === "new") contactPatch.stage = "contacted";
  if (d.orgName && !contact.org_name) contactPatch.org_name = d.orgName; // compose to a known contact with no org yet
  if (Object.keys(contactPatch).length) await db.from("contacts").update({ ...contactPatch, updated_at: now }).eq("id", contact.id);
  // Whoever writes on an unowned thread owns it (the author, for approved emails). Best-effort, like the above.
  const { count: owners } = await db.from("thread_assignees").select("member_id", { count: "exact", head: true }).eq("thread_id", threadId);
  if (owners === 0) await db.from("thread_assignees").upsert({ thread_id: threadId, member_id: who.sentBy }, { ignoreDuplicates: true });

  const sentThread = threadId;
  notifyLater(() => notifySent(sentThread, { by: [who.sentBy, who.approvedBy], byName: who.senderName, to: contact.email, body: d.body }));
  return { ok: true, queued: false, threadId };
}
