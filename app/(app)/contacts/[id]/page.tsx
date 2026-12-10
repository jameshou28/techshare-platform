import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { StatusChip } from "@/components/LabelChip";
import { SubmitButton } from "@/components/SubmitButton";
import { updateContact } from "../../manage-actions";

const STAGES = ["new", "contacted", "replied", "meeting", "partner", "declined"] as const;
type Params = Promise<{ id: string }>;

export default function ContactPage({ params }: { params: Params }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href="/contacts" className="text-sm font-semibold text-sage-dark hover:underline">← Contacts</Link>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Contact params={params} />
      </Suspense>
    </div>
  );
}

async function Contact({ params }: { params: Params }) {
  const { id } = await params;
  await requireMember();
  const db = await supabaseServer();

  const [{ data: c }, { data: threads }, { data: members }] = await Promise.all([
    db.from("contacts").select("id, email, org_name, stage, owner_id, notes, opted_out").eq("id", id).maybeSingle(),
    db.from("threads").select("id, subject, status, last_message_at").eq("contact_id", id).order("last_message_at", { ascending: false }),
    db.from("members").select("id, name, email").eq("active", true).order("name"),
  ]);
  if (!c) notFound();

  const field = "field";
  return (
    <>
      <header>
        <h1 className="page-title">{c.org_name || c.email}</h1>
        {c.org_name && <p className="text-sm text-muted">{c.email}</p>}
        {c.opted_out && (
          <p role="alert" className="mt-2 border border-amber-700 bg-amber-50 p-3 text-sm text-amber-900">
            This contact opted out. Don&apos;t send them outreach.
          </p>
        )}
      </header>

      {/* key: remount with fresh defaults after save */}
      <form key={`${c.stage}:${c.owner_id}:${c.org_name}:${c.notes}`} action={updateContact} className="card grid gap-4 p-6 text-sm sm:grid-cols-2">
        <input type="hidden" name="contactId" value={c.id} />
        <label className="flex flex-col gap-1 font-semibold">
          Organization
          <input name="orgName" defaultValue={c.org_name ?? ""} className={field} />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Stage
          <select name="stage" defaultValue={c.stage} className={field}>
            {STAGES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Owner
          <select name="ownerId" defaultValue={c.owner_id ?? ""} className={field}>
            <option value="">Nobody</option>
            {(members ?? []).map((m) => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold sm:col-span-2">
          Notes
          <textarea name="notes" defaultValue={c.notes ?? ""} rows={4} className={field} />
        </label>
        <SubmitButton pendingText="Saving…" className="justify-self-start btn btn-primary">Save</SubmitButton>
      </form>

      <section className="flex flex-col gap-2">
        <h2 className="font-display text-xl font-bold">Threads</h2>
        {(threads ?? []).length === 0 ? (
          <p className="text-sm text-muted">No threads yet.</p>
        ) : (
          <ul className="card divide-y divide-ink/15 text-sm">
            {(threads ?? []).map((t) => (
              <li key={t.id}>
                <Link href={`/threads/${t.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-sage-light/30">
                  <span className="truncate">{t.subject || "(no subject)"}</span>
                  <span className="flex shrink-0 items-center gap-2 text-muted"><LocalTime iso={t.last_message_at} /><StatusChip status={t.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
