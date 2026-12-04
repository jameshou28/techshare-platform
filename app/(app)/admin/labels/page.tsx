import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { COLORS, LabelChip } from "@/components/LabelChip";
import { createLabel, deleteLabel, saveLabelAccess } from "./actions";

export default function LabelsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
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
      <h1 className="text-xl font-semibold">Labels</h1>
      <p className="text-sm text-zinc-600">
        Anyone can tag threads with normal labels. A <strong>restricted</strong> label hides its threads from every
        member not ticked below (admins always see everything). Restricted with nobody ticked = admins only.
        Only admins can add or remove restricted labels on a thread.
      </p>

      <form action={createLabel} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-sm">
          Name
          <input name="name" required className="rounded border px-2 py-1" />
        </label>
        <label className="flex flex-col text-sm">
          Color
          <select name="color" className="rounded border px-2 py-1">
            {COLORS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 pb-1.5 text-sm">
          <input type="checkbox" name="restricted" /> Restricted
        </label>
        <button className="rounded bg-black px-3 py-1.5 text-sm text-white">Create label</button>
      </form>

      <ul className="flex flex-col gap-3">
        {(labels ?? []).map((l) => {
          const allowed = (l.label_access as { member_id: string }[]).map((a) => a.member_id);
          return (
            <li key={l.id} className="rounded border p-3 text-sm">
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
                  <legend className="mb-1 text-zinc-500">Members who can see restricted threads</legend>
                  {nonAdmins.length === 0 && <span className="text-zinc-500">No non-admin members.</span>}
                  {nonAdmins.map((m) => (
                    <label key={m.id} className="flex items-center gap-1">
                      <input type="checkbox" name="memberId" value={m.id} defaultChecked={allowed.includes(m.id)} />
                      {m.name || m.email}
                    </label>
                  ))}
                </fieldset>
                <div className="flex gap-3">
                  <button className="rounded border px-2 py-1 hover:bg-zinc-50">Save</button>
                  <button formAction={deleteLabel} className="text-red-700 underline">Delete label</button>
                </div>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
