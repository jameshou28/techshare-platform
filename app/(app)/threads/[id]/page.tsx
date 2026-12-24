import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { EmailBody } from "@/components/EmailBody";
import { LocalTime } from "@/components/LocalTime";
import { StatusChip } from "@/components/LabelChip";
import { SendForm } from "@/components/SendForm";
import { SubmitButton } from "@/components/SubmitButton";
import { replyAction } from "../../send-actions";
import { deleteThreadsForever, restoreThreads, trashThreads } from "../../manage-actions";
import { ThreadControls } from "./ThreadControls";
import { CopyFields } from "@/components/CopyFields";
import { replyAllCc } from "@/lib/compose";
import { mailDomain } from "@/lib/outbound";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Params = Promise<{ id: string }>;

export default function ThreadPage({ params }: { params: Params }) {
  return (
    <div className="flex flex-col gap-4">
      <Link href="/inbox" className="text-sm font-semibold text-sage-dark hover:underline">← Inbox</Link>
      <>
        <Thread params={params} />
      </>
    </div>
  );
}

type Attachment = { id: string; filename: string | null; size: number };

async function Thread({ params }: { params: Params }) {
  const { id } = await params;
  const me = await requireMember();
  const supabase = await supabaseServer();

  // Everything is keyed on the id, so it all loads in one round trip; a thread RLS hides comes back null.
  const [{ data: thread }, { data: messages }, { data: drafts }, { data: members }, { data: labels }, { data: viewers }] = await Promise.all([
    supabase
      .from("threads")
      .select("id, subject, status, deleted_at, contacts(id, email, org_name, stage, opted_out, owner_id), thread_assignees(member_id), thread_labels(label_id)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("messages")
      .select("id, direction, from_addr, to_addrs, cc_addrs, bcc_addrs, created_at, html, text, attachments, scan, scan_override_by, members!messages_sent_by_fkey(name, email), approver:members!messages_approved_by_fkey(name, email)")
      .eq("thread_id", id)
      .order("created_at"),
    // Replies waiting for an admin. RLS: admins see all, members only their own.
    supabase
      .from("outbox")
      .select("id, body, status, review_note, created_at, author:members!outbox_author_id_fkey(name, email)")
      .eq("thread_id", id)
      .order("created_at"),
    supabase.from("members").select("id, name, email").eq("active", true).order("name"),
    supabase.from("labels").select("id, name, color, restricted").order("name"),
    supabase.rpc("thread_viewers", { t: id }),
  ]);
  if (!thread) notFound();

  const contact = thread.contacts as unknown as {
    id: string; email: string; org_name: string | null; stage: string; opted_out: boolean; owner_id: string | null;
  } | null;
  const assigned = (thread.thread_assignees as { member_id: string }[]).map((a) => a.member_id);
  const onThread = (thread.thread_labels as { label_id: string }[]).map((l) => l.label_id);
  const canSee = new Set((viewers ?? []) as string[]);
  const needsApproval = me.role !== "admin" && me.needs_approval;
  const cc = contact ? replyAllCc(messages?.at(-1), contact.email, mailDomain()) : [];

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="page-title text-3xl">{thread.subject || "(no subject)"}</h1>
          <p className="text-sm text-muted">
            <StatusChip status={thread.status} />{" "}
            {contact?.org_name ? `${contact.org_name} · ` : ""}{contact?.email} · <span className="capitalize">{contact?.stage}</span>
          </p>
          {/* Only admins get this far on a trashed thread (0017_trash.sql). */}
          {thread.deleted_at && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border border-ink/30 bg-paper p-3 text-sm">
              <span>In Trash since <LocalTime iso={thread.deleted_at} />. Only admins can see it.</span>
              <form action={restoreThreads}>
                <input type="hidden" name="threadId" value={thread.id} />
                <SubmitButton pendingText="Restoring…" className="btn btn-secondary py-1">Restore</SubmitButton>
              </form>
              <details>
                <summary className="cursor-pointer font-semibold text-red-800">Delete forever…</summary>
                <form action={deleteThreadsForever} className="mt-2 flex flex-wrap items-center gap-3">
                  <input type="hidden" name="threadId" value={thread.id} />
                  <input type="hidden" name="leave" />
                  <span className="text-muted">Erases every message in this conversation for everyone. The contact stays. This can&apos;t be undone.</span>
                  <SubmitButton pendingText="Deleting…" className="btn border-red-800 bg-red-800 py-1 text-white">Delete forever</SubmitButton>
                </form>
              </details>
            </div>
          )}
          {contact?.opted_out && (
            <p role="alert" className="border border-amber-700 bg-amber-50 p-3 text-sm text-amber-900">
              This contact opted out. Don&apos;t send them outreach.
            </p>
          )}
        </header>

        <ol className="flex flex-col gap-4">
          {(messages ?? []).map((m) => {
            const sender = m.members as unknown as { name: string | null; email: string } | null;
            const approver = m.approver as unknown as { name: string | null; email: string } | null;
            return (
              <li key={m.id} className={`card p-5 ${m.direction === "out" ? "border-l-4 border-l-sage" : ""}`}>
                <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
                  <span>
                    <strong>{m.direction === "in" ? m.from_addr : "TechShare"}</strong>
                    {m.direction === "out" && sender && <span className="text-muted"> · sent by {sender.name || sender.email}</span>}
                    {approver && <span className="text-muted">, approved by {approver.name || approver.email}</span>}
                    {m.scan_override_by && (
                      <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                        sent despite safety {(m.scan as { verdict: string } | null)?.verdict === "block" ? "block" : "warning"}
                      </span>
                    )}
                    <span className="text-muted"> → {(m.to_addrs as string[]).join(", ")}</span>
                    {m.cc_addrs.length > 0 && <span className="text-muted"> · cc {m.cc_addrs.join(", ")}</span>}
                    {m.bcc_addrs.length > 0 && <span className="text-muted"> · bcc {m.bcc_addrs.join(", ")}</span>}
                  </span>
                  <span className="text-muted"><LocalTime iso={m.created_at} /></span>
                </div>
                <EmailBody html={m.html} text={m.text} />
                {(m.attachments as Attachment[]).length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2 text-sm">
                    {(m.attachments as Attachment[]).map((a) => (
                      <li key={a.id}>
                        <a href={`/api/attachments/${m.id}/${a.id}`} className="btn btn-secondary py-1 text-xs">
                          {a.filename || "attachment"} ({Math.ceil(a.size / 1024)} KB)
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>

        {(drafts ?? []).length > 0 && (
          <ol className="flex flex-col gap-4">
            {(drafts ?? []).map((d) => {
              const author = d.author as unknown as { name: string | null; email: string } | null;
              return (
                <li key={d.id} className="card border-dashed p-5">
                  <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
                    <span>
                      <strong>{d.status === "rejected" ? "Sent back, not sent" : d.status === "sending" ? "Being sent" : "Waiting for approval"}</strong>
                      <span className="text-muted"> · written by {author ? author.name || author.email : "a former member"}</span>
                    </span>
                    <span className="text-muted"><LocalTime iso={d.created_at} /></span>
                  </div>
                  <pre className="font-sans text-sm break-words whitespace-pre-wrap">{d.body}</pre>
                  {d.status === "rejected" && d.review_note && <p className="mt-3 text-sm">Note: {d.review_note}</p>}
                  <Link href="/outbox" className="mt-3 inline-block text-sm font-semibold text-sage-dark hover:underline">
                    {me.role === "admin" ? "Review in Approvals →" : "Open your outbox →"}
                  </Link>
                </li>
              );
            })}
          </ol>
        )}

        {!contact?.opted_out && !thread.deleted_at && (
          <section className="card p-5">
            <h2 className="mb-3 font-display text-lg font-bold">Reply to {contact?.email}</h2>
            {needsApproval && <p className="mb-3 text-sm text-muted">An admin checks your emails before they&apos;re sent.</p>}
            <SendForm
              action={replyAction}
              submitLabel={needsApproval ? "Send for approval" : "Send reply"}
              pendingLabel={needsApproval ? "Checking…" : undefined}
            >
              <input type="hidden" name="threadId" value={thread.id} />
              <textarea name="body" required rows={6} aria-label="Reply" className="field" />
              <CopyFields alsoTo cc={cc.join(", ")} />
            </SendForm>
          </section>
        )}

        {me.role === "admin" && !thread.deleted_at && (
          <form action={trashThreads} className="text-sm">
            <input type="hidden" name="threadId" value={thread.id} />
            <input type="hidden" name="leave" />
            <SubmitButton pendingText="Moving…" className="font-semibold text-red-800 hover:underline">Move to Trash</SubmitButton>
          </form>
        )}
      </div>
      {/* Not in Trash: members can't be listed as assignees there, so saving would drop them. */}
      {contact && !thread.deleted_at && (
        <ThreadControls
          threadId={thread.id}
          status={thread.status}
          assigned={assigned}
          members={members ?? []}
          assignable={(members ?? []).filter((m) => canSee.has(m.id))}
          contact={contact}
          labels={labels ?? []}
          onThread={onThread}
          isAdmin={me.role === "admin"}
        />
      )}
    </div>
  );
}
