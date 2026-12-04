import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { EmailBody } from "@/components/EmailBody";
import { LocalTime } from "@/components/LocalTime";
import { SendForm } from "@/components/SendForm";
import { replyAction } from "../../send-actions";
import { ThreadControls } from "./ThreadControls";

type Params = Promise<{ id: string }>;

export default function ThreadPage({ params }: { params: Params }) {
  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <Link href="/inbox" className="text-sm underline">← Inbox</Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Thread params={params} />
      </Suspense>
    </div>
  );
}

type Attachment = { id: string; filename: string | null; size: number };

async function Thread({ params }: { params: Params }) {
  const { id } = await params;
  const me = await requireMember();
  const supabase = await supabaseServer();

  const { data: thread } = await supabase
    .from("threads")
    .select("id, subject, status, contacts(id, email, org_name, stage, opted_out, owner_id), thread_assignees(member_id), thread_labels(label_id)")
    .eq("id", id)
    .maybeSingle();
  if (!thread) notFound();

  const [{ data: messages }, { data: members }, { data: labels }, { data: viewers }] = await Promise.all([
    supabase
      .from("messages")
      .select("id, direction, from_addr, to_addrs, created_at, html, text, attachments, scan, scan_override_by, members!messages_sent_by_fkey(name, email)")
      .eq("thread_id", id)
      .order("created_at"),
    supabase.from("members").select("id, name, email").eq("active", true).order("name"),
    supabase.from("labels").select("id, name, color, restricted").order("name"),
    supabase.rpc("thread_viewers", { t: id }),
  ]);

  const contact = thread.contacts as unknown as {
    id: string; email: string; org_name: string | null; stage: string; opted_out: boolean; owner_id: string | null;
  } | null;
  const assigned = (thread.thread_assignees as { member_id: string }[]).map((a) => a.member_id);
  const onThread = (thread.thread_labels as { label_id: string }[]).map((l) => l.label_id);
  const canSee = new Set((viewers ?? []) as string[]);

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_16rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">{thread.subject || "(no subject)"}</h1>
          <p className="text-sm text-zinc-600">
            {contact?.org_name ? `${contact.org_name} · ` : ""}{contact?.email} · {contact?.stage} · thread {thread.status}
          </p>
          {contact?.opted_out && (
            <p role="alert" className="rounded bg-amber-50 p-2 text-sm text-amber-900">
              This contact opted out. Don&apos;t send them outreach.
            </p>
          )}
        </header>

        <ol className="flex flex-col gap-4">
          {(messages ?? []).map((m) => {
            const sender = m.members as unknown as { name: string | null; email: string } | null;
            return (
              <li key={m.id} className={`rounded border p-4 ${m.direction === "out" ? "bg-zinc-50" : ""}`}>
                <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
                  <span>
                    <strong>{m.direction === "in" ? m.from_addr : "TechShare"}</strong>
                    {m.direction === "out" && sender && <span className="text-zinc-500"> · sent by {sender.name || sender.email}</span>}
                    {m.scan_override_by && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                        sent despite safety {(m.scan as { verdict: string } | null)?.verdict === "block" ? "block" : "warning"}
                      </span>
                    )}
                    <span className="text-zinc-500"> → {(m.to_addrs as string[]).join(", ")}</span>
                  </span>
                  <span className="text-zinc-500"><LocalTime iso={m.created_at} /></span>
                </div>
                <EmailBody html={m.html} text={m.text} />
                {(m.attachments as Attachment[]).length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2 text-sm">
                    {(m.attachments as Attachment[]).map((a) => (
                      <li key={a.id}>
                        <a href={`/api/attachments/${m.id}/${a.id}`} className="rounded border px-2 py-1 underline">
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

        {!contact?.opted_out && (
          <section className="rounded border p-4">
            <h2 className="mb-2 text-sm font-medium">Reply to {contact?.email}</h2>
            <SendForm action={replyAction} submitLabel="Send reply">
              <input type="hidden" name="threadId" value={thread.id} />
              <textarea name="body" required rows={6} aria-label="Reply" className="rounded border px-3 py-2" />
            </SendForm>
          </section>
        )}
      </div>
      {contact && (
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
