import Link from "next/link";
import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { LabelChip, type Label } from "@/components/LabelChip";

type Search = Promise<{ view?: string; status?: string; label?: string }>;
const VIEWS = ["mine", "unassigned", "all"] as const;
const STATUSES = ["open", "waiting", "done", "any"] as const;

export default function InboxPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Inbox</h1>
        <Link href="/compose" className="rounded bg-black px-3 py-1.5 text-sm text-white">New email</Link>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <ThreadList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ThreadList({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const view = VIEWS.find((v) => v === sp.view) ?? "all";
  const status = STATUSES.find((s) => s === sp.status) ?? "open";
  const me = await requireMember();
  const supabase = await supabaseServer();
  const { data: labels } = await supabase.from("labels").select("id, name, color, restricted").order("name");
  const label = (labels ?? []).find((l) => l.id === sp.label)?.id ?? "";

  let q = supabase
    .from("threads")
    .select("id, subject, status, last_message_at, contacts(email, org_name), thread_assignees(members(id, name, email)), thread_labels(labels(id, name, color, restricted))")
    .order("last_message_at", { ascending: false })
    .limit(200);
  if (status !== "any") q = q.eq("status", status);
  const { data } = await q;

  type Row = {
    id: string; subject: string; status: string; last_message_at: string;
    contacts: { email: string; org_name: string | null } | null;
    thread_assignees: { members: { id: string; name: string | null; email: string } | null }[];
    thread_labels: { labels: Label | null }[];
  };
  // ponytail: assignee filter runs in JS over the latest 200 threads; move it into SQL if the inbox outgrows that.
  const rows = ((data ?? []) as unknown as Row[]).filter((t) => {
    const ids = t.thread_assignees.map((a) => a.members?.id);
    if (label && !t.thread_labels.some((l) => l.labels?.id === label)) return false;
    return view === "mine" ? ids.includes(me.id) : view === "unassigned" ? ids.length === 0 : true;
  });

  const href = (p: { view?: string; status?: string; label?: string }) =>
    `/inbox?${new URLSearchParams({ view, status, label, ...p })}`;
  const pill = (active: boolean) =>
    `rounded px-2 py-1 ${active ? "bg-black text-white" : "hover:bg-zinc-100"}`;

  return (
    <>
      <div className="flex flex-wrap gap-4 text-sm">
        <div className="flex gap-1">
          {VIEWS.map((v) => <Link key={v} href={href({ view: v })} className={pill(v === view)}>{v[0].toUpperCase() + v.slice(1)}</Link>)}
        </div>
        <div className="flex gap-1">
          {STATUSES.map((s) => <Link key={s} href={href({ status: s })} className={pill(s === status)}>{s[0].toUpperCase() + s.slice(1)}</Link>)}
        </div>
        {(labels ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <Link href={href({ label: "" })} className={pill(!label)}>Any label</Link>
            {(labels ?? []).map((l) => (
              <Link key={l.id} href={href({ label: l.id })} className={pill(l.id === label)}>{l.name}</Link>
            ))}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No threads here.</p>
      ) : (
        <ul className="divide-y rounded border">
          {rows.map((t) => (
            <li key={t.id}>
              <Link href={`/threads/${t.id}`} className="grid grid-cols-[1fr_auto] gap-x-4 px-4 py-3 hover:bg-zinc-50">
                <span className="truncate font-medium">{t.contacts?.org_name || t.contacts?.email}</span>
                <span className="text-xs text-zinc-500"><LocalTime iso={t.last_message_at} /></span>
                <span className="flex min-w-0 items-center gap-1 text-sm text-zinc-700">
                  <span className="truncate">{t.subject || "(no subject)"}</span>
                  {t.thread_labels.map((l) => l.labels && <LabelChip key={l.labels.id} label={l.labels} />)}
                </span>
                <span className="text-xs text-zinc-500">
                  {t.status}
                  {t.thread_assignees.length > 0 && ` · ${t.thread_assignees.map((a) => a.members?.name || a.members?.email).join(", ")}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
