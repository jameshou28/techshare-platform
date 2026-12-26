import type { SupabaseClient } from "@supabase/supabase-js";
import { DUPLICATE } from "./enums.ts";
import { isOurs, RESERVED, rootDomain } from "./alias.ts";
import { bareAddress as bare, chooseThread, htmlToText, isAutoReply, isMessageId, isOptOut, referencedIds } from "./threading.ts";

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
  | { skipped: "not_for_outreach" | "from_us" | "duplicate" }
  | { threadId: string; messageId: string; newThread: boolean; autoReply: boolean };

const angle = (id: string) => (id.startsWith("<") ? id : `<${id}>`);

// Saves one inbound email: contact, thread, message. Safe to call twice for the same email.
// The message is saved last. Any earlier failure throws, the webhook answers 5xx and Resend retries.
// A retry after the message is saved counts as a duplicate, so everything else (the opt-out above all)
// must already be stored by then.
export async function ingest(db: SupabaseClient, email: ReceivedEmail, outreachAddr: string): Promise<IngestResult> {
  // Kept: mail to the outreach address, a group's address, or a member's (members who left included, so late
  // replies aren't lost). Anything else on the domain, notify@ above all, is dropped so replies to notifications can't loop.
  const recipients = [...email.to, ...(email.cc ?? []), ...email.received_for].map(bare);
  const outreach = bare(outreachAddr); // OUTREACH_FROM may carry a display name
  const domain = outreach.split("@")[1];
  const from = bare(email.from);
  // Mail from our own domain is the app's (a notification, or an email to ourselves), never a contact's. Kept, a
  // notification to a TechShare address would make a thread, which notifies that address again, and so on.
  if (isOurs(from, domain)) return { skipped: "from_us" };
  const localsAt = (d: string) =>
    [...new Set(recipients.filter((r) => r.endsWith(`@${d}`)).map((r) => r.split("@")[0]))].filter((l) => !RESERVED.includes(l));
  const locals = localsAt(domain);
  let owner: { id: string; active: boolean; alias: string } | null = null;
  // An admin's address on the root domain (james@techshareproject.org), used to sign up for services. Wins over every
  // other address on the email, because its threads are the most private: admin_only (0018_admin_addresses.sql).
  // A member's alias doesn't work there. After an admin leaves or is renamed, addresses with threads keep receiving.
  const root = rootDomain(domain);
  const rootLocals = root ? localsAt(root) : [];
  let adminMailbox: string | null = null;
  if (rootLocals.length) {
    const { data: admin, error } = await db
      .from("members").select("id, active, alias").in("alias", rootLocals).eq("role", "admin").eq("active", true).limit(1).maybeSingle();
    if (error) throw error;
    if (admin) {
      owner = admin;
      adminMailbox = `${admin.alias}@${root}`;
    } else {
      const { data: old, error: oldErr } = await db
        .from("threads").select("mailbox").in("mailbox", rootLocals.map((l) => `${l}@${root}`)).limit(1).maybeSingle();
      if (oldErr) throw oldErr;
      adminMailbox = old?.mailbox ?? null;
    }
  }
  // A group (a label with an address, 0015_group_addresses.sql) wins over a member copied on the same email, and
  // the first group over later ones: a thread has one address.
  let group: string | null = null;
  let groupMailboxes: string[] = [];
  if (!adminMailbox && (locals.length || recipients.includes(outreach))) {
    const { data: groups, error: gErr } = await db.from("labels").select("alias").not("alias", "is", null);
    if (gErr) throw gErr;
    group = locals.find((l) => groups.some((g) => g.alias === l)) ?? null;
    groupMailboxes = groups.map((g) => `${g.alias}@${domain}`);
  }
  if (!adminMailbox && locals.length && !group) {
    const { data, error } = await db.from("members").select("id, active, alias").in("alias", locals).limit(1).maybeSingle();
    if (error) throw error;
    owner = data;
  }
  const alias = group ?? owner?.alias;
  const mailbox = adminMailbox ?? (alias ? `${alias}@${domain}` : null);
  let oldAddress = false; // an address an admin has since renamed: threads that started on it still get replies
  if (!mailbox && locals.length && !recipients.includes(outreach)) {
    const { data, error } = await db.from("threads").select("id").in("mailbox", locals.map((l) => `${l}@${domain}`)).limit(1).maybeSingle();
    if (error) throw error;
    oldAddress = !!data;
  }
  if (!mailbox && !oldAddress && !recipients.includes(outreach)) return { skipped: "not_for_outreach" };

  const { data: seen } = await db.from("messages").select("id").eq("resend_email_id", email.id).maybeSingle();
  if (seen) return { skipped: "duplicate" };

  const { error: upErr } = await db.from("contacts").upsert({ email: from }, { onConflict: "email", ignoreDuplicates: true });
  if (upErr) throw upErr;
  const { data: contact, error: cErr } = await db.from("contacts").select("id, stage").eq("email", from).single();
  if (cErr) throw cErr;

  const now = new Date().toISOString();
  const contactPatch: Record<string, unknown> = { updated_at: now };
  if (isOptOut(email.text || htmlToText(email.html ?? ""))) contactPatch.opted_out = true;
  // Services an admin signed up for aren't leads, so their stage stays put.
  if (!adminMailbox && (contact.stage === "new" || contact.stage === "contacted")) contactPatch.stage = "replied";
  const { error: pErr } = await db.from("contacts").update(contactPatch).eq("id", contact.id);
  if (pErr) throw pErr;

  const refs = referencedIds(email.headers);
  const [{ data: refRows, error: rErr }, { data: open, error: oErr }] = await Promise.all([
    refs.length
      ? db.from("messages").select("thread_id, message_id_header, threads(mailbox)").in("message_id_header", refs)
      : Promise.resolve({ data: [] as { thread_id: string; message_id_header: string; threads: unknown }[], error: null }),
    db.from("threads").select("id, subject, mailbox, deleted_at").eq("contact_id", contact.id).neq("status", "done"),
  ]);
  if (rErr || oErr) throw rErr ?? oErr; // guessing wrong here would split the conversation

  // Group mail stays where only the group sees it, and other mail stays out of there. The exception is a reply that
  // was also sent to the address of the conversation it answers (a group cc'd on it): that conversation keeps it.
  // Admin mail only joins admin-only conversations, and other mail never does, whatever it replies to.
  const isAdminMailbox = (m: string | null) => !!root && !!m?.endsWith(`@${root}`);
  const replyFits = (threadMailbox: string | null) =>
    isAdminMailbox(threadMailbox) === !!adminMailbox &&
    (!(group || adminMailbox) || threadMailbox === mailbox || recipients.includes(threadMailbox ?? outreach));
  const subjectFits = (threadMailbox: string | null) =>
    group || adminMailbox
      ? threadMailbox === mailbox
      : !isAdminMailbox(threadMailbox) && (!threadMailbox || !groupMailboxes.includes(threadMailbox));

  let threadId = chooseThread(
    { refs, subject: email.subject },
    {
      threadByMessageId: new Map(
        (refRows ?? [])
          .filter((r) => replyFits((r.threads as unknown as { mailbox: string | null }).mailbox))
          .map((r) => [r.message_id_header, r.thread_id]),
      ),
      openThreadsForContact: (open ?? []).filter((t) => !t.deleted_at && subjectFits(t.mailbox)),
    },
  );
  const newThread = !threadId;
  if (!threadId) {
    const { data, error } = await db
      .from("threads")
      .insert({ contact_id: contact.id, subject: email.subject, last_message_at: now, mailbox, admin_only: !!adminMailbox })
      .select("id")
      .single();
    if (error) throw error;
    threadId = data.id as string;
    if (owner?.active) {
      const { error: aErr } = await db.from("thread_assignees").upsert({ thread_id: threadId, member_id: owner.id }, { ignoreDuplicates: true });
      if (aErr) throw aErr;
    }
  } else {
    // A reply brings its conversation back from Trash.
    const { error } = await db.from("threads").update({ status: "open", last_message_at: now, deleted_at: null }).eq("id", threadId);
    if (error) throw error;
  }

  const { data: msg, error: mErr } = await db
    .from("messages")
    .insert({
      thread_id: threadId,
      direction: "in",
      resend_email_id: email.id,
      message_id_header: email.message_id && isMessageId(angle(email.message_id)) ? angle(email.message_id) : null,
      in_reply_to: refs[0] ?? null,
      from_addr: email.from,
      to_addrs: email.to,
      cc_addrs: email.cc ?? [],
      subject: email.subject,
      html: email.html,
      text: email.text,
      attachments: email.attachments.map(({ id, filename, size, content_type }) => ({ id, filename, size, content_type })),
    })
    .select("id")
    .single();
  if (mErr?.code === DUPLICATE) return { skipped: "duplicate" }; // webhook retry raced us
  if (mErr) throw mErr;

  // Sign-in codes are often marked auto-generated, like out-of-office replies, but those are worth a notification.
  return { threadId, messageId: msg.id as string, newThread, autoReply: !adminMailbox && isAutoReply(email.headers) };
}
