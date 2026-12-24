import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { check, supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { SubmitButton } from "@/components/SubmitButton";
import { aliasAddress } from "@/lib/outbound";
import type { ScanResult } from "@/lib/scan-rules";
import { approve, removeDraft, sendBack } from "./actions";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

// Admins: "Approvals", every email waiting for an OK. Members: "Outbox", their own waiting and sent-back emails.
export default function OutboxPage() {
  return (
    <>
      <Outbox />
    </>
  );
}

type Person = { name: string | null; email: string } | null;
type Draft = {
  id: string; thread_id: string | null; to_addr: string; also_to: string[]; cc_addrs: string[]; bcc_addrs: string[]; org_name: string | null; subject: string; body: string;
  scan: ScanResult; status: "pending" | "sending" | "rejected"; error: string | null; review_note: string | null; created_at: string; token_id: string | null; from_alias: string | null;
  author: Person; reviewer: Person;
};

const who = (p: Person) => (p ? p.name || p.email : "a former member");

async function Outbox() {
  const me = await requireMember();
  const isAdmin = me.role === "admin";
  const db = await supabaseServer();
  // RLS: admins get every draft, members only their own.
  let q = db
    .from("outbox")
    .select("id, thread_id, to_addr, also_to, cc_addrs, bcc_addrs, org_name, subject, body, scan, status, error, review_note, created_at, token_id, from_alias, author:members!outbox_author_id_fkey(name, email), reviewer:members!outbox_reviewed_by_fkey(name, email)")
    .order("created_at");
  if (isAdmin) q = q.in("status", ["pending", "sending"]);
  const { data } = check(await q); // an empty list must mean nothing is waiting, not that the query failed
  const drafts = (data ?? []) as unknown as Draft[];

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">{isAdmin ? "Admin" : "Your emails"}</p>
        <h1 className="page-title">{isAdmin ? "Approvals" : "Outbox"}</h1>
      </div>
      <p className="text-sm text-muted">
        {isAdmin
          ? "Emails waiting for an admin's OK. Approving sends one exactly as written; sending it back returns it to the author with your note. Turn approval on or off for each person under Members."
          : "An admin checks your emails before they go out. They wait here until then, and you get an email when one is sent or sent back."}
      </p>

      {drafts.length === 0 ? (
        <div className="card py-14 text-center">
          <p className="font-display text-xl font-bold">Nothing waiting.</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {drafts.map((d) => (
            <li key={d.id} className="card flex flex-col gap-3 p-5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="eyebrow">
                  {d.thread_id ? "Reply" : "New conversation"}
                  {d.status === "rejected" && " · sent back"}
                  {d.status === "sending" && " · being sent"}
                </span>
                <span className="text-muted"><LocalTime iso={d.created_at} /></span>
              </div>
              <div>
                <h2 className="font-display text-lg font-bold">{d.subject || "(no subject)"}</h2>
                <p className="text-muted">
                  To {d.org_name ? `${d.org_name} (${d.to_addr})` : d.to_addr}
                  {d.also_to.length > 0 && `, ${d.also_to.join(", ")}`}
                  {d.cc_addrs.length > 0 && ` · cc ${d.cc_addrs.join(", ")}`}
                  {d.bcc_addrs.length > 0 && ` · bcc ${d.bcc_addrs.join(", ")}`}
                  {d.from_alias && ` · from ${aliasAddress(d.from_alias)}`}
                  {isAdmin && ` · written by ${who(d.author)}`}
                </p>
                {isAdmin && d.token_id && (
                  <p className="mt-1 text-xs text-muted">Written by {who(d.author)}&apos;s AI agent. Approving it also lets that agent send on its own when the safety scan passes.</p>
                )}
              </div>

              {d.scan.verdict !== "ok" && (
                <div className="border border-amber-700 bg-amber-50 p-3 text-amber-900">
                  <p className="font-bold">
                    {d.token_id
                      ? "The safety scan flagged this, so it's held for review."
                      : <>The safety scan flagged this. {isAdmin ? who(d.author) : "You"} chose to send it anyway.</>}
                  </p>
                  <ul className="list-disc pl-5">
                    {d.scan.findings.map((f, i) => (
                      <li key={i}>
                        <span className="font-semibold">{f.category}</span>
                        {f.excerpt && <> (<code>{f.excerpt}</code>)</>}: {f.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <pre className="border border-ink/15 bg-white p-3 font-sans break-words whitespace-pre-wrap">{d.body}</pre>

              {d.error && (
                <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">
                  Not sent: {d.error}
                </p>
              )}
              {d.status === "rejected" && (
                <p className="border border-ink/30 bg-paper p-3">
                  Sent back by {who(d.reviewer)}{d.review_note ? `: ${d.review_note}` : "."}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                {isAdmin ? (
                  <>
                    <form action={approve}>
                      <input type="hidden" name="id" value={d.id} />
                      <input type="hidden" name="threadId" value={d.thread_id ?? ""} />
                      <SubmitButton pendingText="Sending…" className="btn btn-primary">
                        {d.status === "sending" ? "Retry sending" : "Approve and send"}
                      </SubmitButton>
                    </form>
                    {d.thread_id && (
                      <Link href={`/threads/${d.thread_id}`} className="font-semibold text-sage-dark hover:underline">Open thread →</Link>
                    )}
                    {d.status === "pending" && (
                      <details className="basis-full">
                        <summary className="cursor-pointer font-semibold text-red-700">Send back…</summary>
                        <form action={sendBack} className="mt-2 flex flex-col gap-2">
                          <input type="hidden" name="id" value={d.id} />
                          <textarea name="note" rows={2} className="field" aria-label="Note to the author" placeholder="What should they change? (optional)" />
                          <SubmitButton pendingText="Sending back…" className="btn btn-secondary self-start">Send back</SubmitButton>
                        </form>
                      </details>
                    )}
                    {/* Its email went out but couldn't be recorded (see the error): nothing left to send, so let an admin clear it. */}
                    {d.status === "sending" && d.error && (
                      <form action={removeDraft}>
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="threadId" value={d.thread_id ?? ""} />
                        <SubmitButton pendingText="Removing…" className="btn btn-secondary">Remove from the queue</SubmitButton>
                      </form>
                    )}
                  </>
                ) : d.status !== "sending" && (
                  <form action={removeDraft}>
                    <input type="hidden" name="id" value={d.id} />
                    <input type="hidden" name="threadId" value={d.thread_id ?? ""} />
                    <SubmitButton pendingText="Removing…" className="btn btn-secondary">
                      {d.status === "pending" ? "Withdraw" : "Dismiss"}
                    </SubmitButton>
                  </form>
                )}
                {!isAdmin && d.thread_id && (
                  <Link href={`/threads/${d.thread_id}`} className="font-semibold text-sage-dark hover:underline">Open thread →</Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
