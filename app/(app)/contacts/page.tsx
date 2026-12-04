import Link from "next/link";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";

const STAGES = ["all", "new", "contacted", "replied", "meeting", "partner", "declined"] as const;
type Search = Promise<{ stage?: string }>;

export default function ContactsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Contacts</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <ContactTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ContactTable({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const stage = STAGES.find((s) => s === sp.stage) ?? "all";
  await requireMember();
  const db = await supabaseServer();

  let q = db
    .from("contacts")
    .select("id, email, org_name, stage, opted_out, updated_at, owner:members(name, email), threads(count)")
    .order("updated_at", { ascending: false })
    .limit(500);
  if (stage !== "all") q = q.eq("stage", stage);
  const { data } = await q;

  type Row = {
    id: string; email: string; org_name: string | null; stage: string; opted_out: boolean; updated_at: string;
    owner: { name: string | null; email: string } | null; threads: { count: number }[];
  };
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <nav className="flex flex-wrap gap-1 text-sm" aria-label="Filter by stage">
        {STAGES.map((s) => (
          <Link
            key={s}
            href={s === "all" ? "/contacts" : `/contacts?stage=${s}`}
            className={`rounded px-2 py-1 ${s === stage ? "bg-black text-white" : "hover:bg-zinc-100"}`}
          >
            {s}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No contacts here.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="border-b text-zinc-500">
            <tr><th className="py-2">Organization / email</th><th>Stage</th><th>Owner</th><th>Threads</th><th>Updated</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-b">
                <td className="py-2">
                  <Link href={`/contacts/${c.id}`} className="underline">{c.org_name || c.email}</Link>
                  {c.org_name && <div className="text-xs text-zinc-500">{c.email}</div>}
                </td>
                <td>{c.stage}{c.opted_out && <span className="ml-1 text-xs text-amber-700">(opted out)</span>}</td>
                <td>{c.owner ? c.owner.name || c.owner.email : "—"}</td>
                <td>{c.threads[0]?.count ?? 0}</td>
                <td className="text-zinc-500"><LocalTime iso={c.updated_at} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
