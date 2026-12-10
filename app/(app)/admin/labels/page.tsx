import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { COLORS, LabelChip } from "@/components/LabelChip";
import { SubmitButton } from "@/components/SubmitButton";
import { createLabel, deleteLabel, saveLabelAccess } from "./actions";

export default function LabelsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
      <Labels />
    </Suspense>
  );
}

async function Labels() {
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
        Anyone can tag threads with normal labels. A <strong>restricted</strong> label hides its threads from every
        member not ticked below (admins always see everything). Restricted with nobody ticked = admins only.
        Only admins can add or remove restricted labels on a thread.
      </p>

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
                <div className="flex gap-3">
                  <button className="btn btn-secondary">Save</button>
                  <button formAction={deleteLabel} className="font-semibold text-red-700 hover:underline">Delete label</button>
                </div>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
