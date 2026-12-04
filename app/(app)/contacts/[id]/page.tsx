import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { updateContact } from "../../manage-actions";

const STAGES = ["new", "contacted", "replied", "meeting", "partner", "declined"] as const;
type Params = Promise<{ id: string }>;

export default function ContactPage({ params }: { params: Params }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link href="/contacts" className="text-sm underline">← Contacts</Link>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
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

  const field = "rounded border px-3 py-2";
  return (
    <>
      <header>
        <h1 className="text-xl font-semibold">{c.org_name || c.email}</h1>
        {c.org_name && <p className="text-sm text-zinc-600">{c.email}</p>}
        {c.opted_out && (
          <p role="alert" className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">
            This contact opted out. Don&apos;t send them outreach.
          </p>
        )}
      </header>

      {/* key: remount with fresh defaults after save */}
      <form key={`${c.stage}:${c.owner_id}:${c.org_name}:${c.notes}`} action={updateContact} className="grid gap-3 rounded border p-4 text-sm sm:grid-cols-2">
        <input type="hidden" name="contactId" value={c.id} />
        <label className="flex flex-col gap-1">
          Organization
          <input name="orgName" defaultValue={c.org_name ?? ""} className={field} />
        </label>
        <label className="flex flex-col gap-1">
          Stage
          <select name="stage" defaultValue={c.stage} className={field}>
            {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Owner
          <select name="ownerId" defaultValue={c.owner_id ?? ""} className={field}>
            <option value="">Nobody</option>
            {(members ?? []).map((m) => <option key={m.id} value={m.id}>{m.name || m.email}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          Notes
          <textarea name="notes" defaultValue={c.notes ?? ""} rows={4} className={field} />
        </label>
        <button className="justify-self-start rounded bg-black px-3 py-1.5 text-white">Save</button>
      </form>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Threads</h2>
        {(threads ?? []).length === 0 ? (
          <p className="text-sm text-zinc-500">No threads yet.</p>
        ) : (
          <ul className="divide-y rounded border text-sm">
            {(threads ?? []).map((t) => (
              <li key={t.id}>
                <Link href={`/threads/${t.id}`} className="flex justify-between gap-4 px-4 py-2 hover:bg-zinc-50">
                  <span className="truncate">{t.subject || "(no subject)"}</span>
                  <span className="shrink-0 text-zinc-500">{t.status} · <LocalTime iso={t.last_message_at} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
