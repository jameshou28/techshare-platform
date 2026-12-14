import Link from "next/link";
import { RefreshButton } from "@/components/RefreshButton";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { LocalTime } from "@/components/LocalTime";
import { LabelChip, StatusChip, type Label } from "@/components/LabelChip";
import { THREAD_STATUSES } from "@/lib/enums";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Search = Promise<{ view?: string; status?: string; label?: string }>;
const VIEWS = ["mine", "unassigned", "all"] as const;
const STATUSES = [...THREAD_STATUSES, "any"] as const;

export default function InboxPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Shared outreach</p>
          <h1 className="page-title">Inbox</h1>
        </div>
        <RefreshButton />
      </div>
      <ThreadList searchParams={searchParams} />
    </div>
  );
}

async function ThreadList({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const view = VIEWS.find((v) => v === sp.view) ?? "all";
  const status = STATUSES.find((s) => s === sp.status) ?? "open";
  const me = await requireMember();
  const supabase = await supabaseServer();

  let q = supabase
    .from("threads")
    .select("id, subject, status, last_message_at, contacts(email, org_name), thread_assignees(members(id, name, email)), thread_labels(labels(id, name, color, restricted)), messages(count), last:messages(snippet)")
    .order("last_message_at", { ascending: false })
    .order("created_at", { referencedTable: "last", ascending: false })
    .limit(1, { referencedTable: "last" })
    .limit(200);
  if (status !== "any") q = q.eq("status", status);
  // One round trip for both: the label filter is applied in JS below, so threads don't wait for labels.
  const [{ data: labels }, { data }] = await Promise.all([
    supabase.from("labels").select("id, name, color, restricted").order("name"),
    q,
  ]);
  const label = (labels ?? []).find((l) => l.id === sp.label)?.id ?? "";

  type Row = {
    id: string; subject: string; status: string; last_message_at: string;
    contacts: { email: string; org_name: string | null } | null;
    thread_assignees: { members: { id: string; name: string | null; email: string } | null }[];
    thread_labels: { labels: Label | null }[];
    messages: { count: number }[];
    last: { snippet: string | null }[];
  };
  // ponytail: assignee filter runs in JS over the latest 200 threads; move it into SQL if the inbox outgrows that.
  const rows = ((data ?? []) as unknown as Row[]).filter((t) => {
    const ids = t.thread_assignees.map((a) => a.members?.id);
    if (label && !t.thread_labels.some((l) => l.labels?.id === label)) return false;
    return view === "mine" ? ids.includes(me.id) : view === "unassigned" ? ids.length === 0 : true;
  });

  const href = (p: { view?: string; status?: string; label?: string }) =>
    `/inbox?${new URLSearchParams({ view, status, label, ...p })}`;
  // aria-current: the selected filter is announced, not only shown by color.
  const pill = (active: boolean) => ({ className: `tab ${active ? "tab-on" : ""}`, "aria-current": active ? ("page" as const) : undefined });

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-0 sm:divide-x sm:divide-ink/20 border-y border-ink/20 py-2">
        <div role="group" aria-label="Assigned to" className="flex gap-1 sm:px-4 sm:first:pl-0">
          {VIEWS.map((v) => <Link key={v} href={href({ view: v })} {...pill(v === view)}><span className="capitalize">{v}</span></Link>)}
        </div>
        <div role="group" aria-label="Status" className="flex gap-1 sm:px-4 sm:first:pl-0">
          {STATUSES.map((s) => (
            <Link key={s} href={href({ status: s })} {...pill(s === status)}>{s === "any" ? "Any status" : <span className="capitalize">{s}</span>}</Link>
          ))}
        </div>
        {(labels ?? []).length > 0 && (
          <div role="group" aria-label="Label" className="flex flex-wrap items-center gap-1 sm:px-4">
            <Link href={href({ label: "" })} {...pill(!label)}>Any label</Link>
            {(labels ?? []).map((l) => (
              <Link key={l.id} href={href({ label: l.id })} {...pill(l.id === label)}>{l.name}</Link>
            ))}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="card py-14 text-center">
          <p className="font-display text-xl font-bold">Nothing here.</p>
          <p className="mt-1 text-sm text-muted">Try another filter, or start a conversation with New email.</p>
        </div>
      ) : (
        <ul className="card divide-y divide-ink/15">
          {rows.map((t) => {
            const count = t.messages[0]?.count ?? 0;
            const snippet = t.last[0]?.snippet;
            const who = t.thread_assignees.map((a) => a.members?.name || a.members?.email).join(", ");
            return (
              <li key={t.id}>
                {/* One line on desktop (sender · subject - snippet · labels · status · time), stacked on phones */}
                <Link
                  href={`/threads/${t.id}`}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-5 py-3 text-sm hover:bg-sage-light/30 sm:grid-cols-[13rem_1fr_auto_auto]"
                >
                  <span className="col-start-1 row-start-1 truncate font-bold">
                    {t.contacts?.org_name || t.contacts?.email}
                    {count > 1 && <span className="ml-1.5 font-normal text-muted">{count}</span>}
                  </span>
                  <span className="col-start-1 row-start-2 flex min-w-0 items-center gap-1.5 sm:col-start-2 sm:row-start-1">
                    <span className="truncate">
                      <span className="font-semibold">{t.subject || "(no subject)"}</span>
                      {snippet && <span className="text-muted">{" - "}{snippet}</span>}
                    </span>
                    {t.thread_labels.map((l) => l.labels && <LabelChip key={l.labels.id} label={l.labels} />)}
                  </span>
                  <span className="col-start-2 row-start-2 flex items-center justify-end gap-2 sm:col-start-3 sm:row-start-1">
                    {who && <span className="hidden max-w-40 truncate text-xs text-muted lg:inline" title={`Assigned to ${who}`}>{who}</span>}
                    <StatusChip status={t.status} />
                  </span>
                  <span className="col-start-2 row-start-1 text-right text-xs font-bold whitespace-nowrap sm:col-start-4 sm:min-w-16">
                    <LocalTime iso={t.last_message_at} short />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
