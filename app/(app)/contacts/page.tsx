import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { STAGES as ALL_STAGES } from "@/lib/enums";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

const STAGES = ["all", ...ALL_STAGES] as const;
type Search = Promise<{ stage?: string }>;

export default function ContactsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="eyebrow">Outreach pipeline</p>
        <h1 className="page-title">Contacts</h1>
      </div>
      <>
        <ContactTable searchParams={searchParams} />
      </>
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
    .is("threads.deleted_at", null) // the count leaves out Trash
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
      <nav className="flex flex-wrap gap-1 border-y border-ink/20 py-2" aria-label="Filter by stage">
        {STAGES.map((s) => (
          <Link
            key={s}
            href={s === "all" ? "/contacts" : `/contacts?stage=${s}`}
            aria-current={s === stage ? "page" : undefined}
            className={`tab capitalize ${s === stage ? "tab-on" : ""}`}
          >
            {s}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="card py-14 text-center text-sm text-muted">No contacts here.</p>
      ) : (
        // overflow-x-auto: on a phone the table scrolls inside its card instead of widening the page
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm [&_td]:px-4 [&_th]:px-4">
            <thead className="border-b border-ink text-xs tracking-wider text-muted uppercase">
              <tr><th className="py-2">Organization / email</th><th>Stage</th><th>Owner</th><th>Threads</th><th>Updated</th></tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-ink/15">
                  <td className="py-2">
                    <Link href={`/contacts/${c.id}`} className="font-bold hover:underline">{c.org_name || c.email}</Link>
                    {c.org_name && <div className="text-xs text-muted">{c.email}</div>}
                  </td>
                  <td className="capitalize">{c.stage}{c.opted_out && <span className="ml-1 text-xs font-semibold text-amber-800 normal-case">(opted out)</span>}</td>
                  <td>{c.owner ? c.owner.name || c.owner.email : "—"}</td>
                  <td>{c.threads[0]?.count ?? 0}</td>
                  <td className="text-muted"><LocalTime iso={c.updated_at} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
