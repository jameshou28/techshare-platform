import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { COLORS, LabelChip } from "@/components/LabelChip";
import { SubmitButton } from "@/components/SubmitButton";
import { createLabel, deleteLabel, saveLabelAccess } from "./actions";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Search = Promise<{ taken?: string }>;

export default function LabelsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <Labels searchParams={searchParams} />
    </>
  );
}

async function Labels({ searchParams }: { searchParams: Search }) {
  const { taken } = await searchParams;
  await requireAdmin();
  const db = await supabaseServer();
  const [{ data: labels }, { data: members }] = await Promise.all([
    db.from("labels").select("id, name, color, restricted, label_access(member_id)").order("name"),
    db.from("members").select("id, name, email, role").eq("active", true).order("name"),
  ]);
  const nonAdmins = (members ?? []).filter((m) => m.role !== "admin");

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="page-title">Labels</h1>
      </div>
      <p className="text-sm text-muted">
        Anyone can put a normal label on a thread. A <strong>restricted</strong> label hides its threads from everyone
        except the members ticked below, and with nobody ticked only admins see them. Admins see everything, and
        they&apos;re the only ones who can add or remove a restricted label.
      </p>

      {taken && (
        <p role="alert" className="border border-red-800 bg-red-50 p-3 text-sm text-red-900">
          There&apos;s already a label called &ldquo;{taken}&rdquo;. Pick another name.
        </p>
      )}
      <form action={createLabel} className="card flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Name
          <input name="name" required className="field py-1.5" />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Color
          <select name="color" className="field py-1.5">
            {COLORS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 pb-1.5 text-sm">
          <input type="checkbox" name="restricted" /> Restricted
        </label>
        <SubmitButton pendingText="Creating…" className="btn btn-primary">Create label</SubmitButton>
      </form>

      <ul className="flex flex-col gap-3">
        {(labels ?? []).map((l) => {
          const allowed = (l.label_access as { member_id: string }[]).map((a) => a.member_id);
          return (
            <li key={l.id} className="card p-4 text-sm">
              {/* key: remount with saved values; React resets uncontrolled forms to first-render defaults */}
              <form key={`${l.restricted}:${allowed.join()}`} action={saveLabelAccess} className="flex flex-col gap-2">
                <input type="hidden" name="id" value={l.id} />
                <div className="flex items-center gap-3">
                  <LabelChip label={l} />
                  <label className="flex items-center gap-1">
                    <input type="checkbox" name="restricted" defaultChecked={l.restricted} /> Restricted
                  </label>
                </div>
                <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
                  <legend className="mb-1 text-muted">Members who can see restricted threads</legend>
                  {nonAdmins.length === 0 && <span className="text-muted">No non-admin members.</span>}
                  {nonAdmins.map((m) => (
                    <label key={m.id} className="flex items-center gap-1">
                      <input type="checkbox" name="memberId" value={m.id} defaultChecked={allowed.includes(m.id)} />
                      {m.name || m.email}
                    </label>
                  ))}
                </fieldset>
                <button className="self-start btn btn-secondary">Save</button>
              </form>
              {/* Deleting takes the label off every thread and can't be undone, so it needs a second click. */}
              <details className="mt-3 border-t border-ink/15 pt-3">
                <summary className="cursor-pointer font-semibold text-red-700">Delete label…</summary>
                <form action={deleteLabel} className="mt-2 flex flex-col gap-2">
                  <input type="hidden" name="id" value={l.id} />
                  <p>
                    This takes &ldquo;{l.name}&rdquo; off every thread and can&apos;t be undone.
                    {l.restricted && " Threads it hides become visible to every member."}
                  </p>
                  <button className="btn btn-secondary self-start text-red-700">Delete {l.name}</button>
                </form>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
