import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { COLORS, LabelChip, type Label } from "@/components/LabelChip";
import { SubmitButton } from "@/components/SubmitButton";
import { aliasAddress, mailDomain } from "@/lib/outbound";
import { createGroup, createLabel, deleteLabel, saveLabelAccess } from "./actions";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Search = Promise<{ taken?: string; a?: string; bad?: string }>;
type Member = { id: string; name: string | null; email: string; role: string };
type Row = Label & { alias: string | null; label_access: { member_id: string }[] };

export default function LabelsPage({ searchParams }: { searchParams: Search }) {
  return (
    <>
      <Labels searchParams={searchParams} />
    </>
  );
}

// A group is a label with an address (0015_group_addresses.sql), so both live here and save the same way.
async function Labels({ searchParams }: { searchParams: Search }) {
  const { taken, a, bad } = await searchParams;
  await requireAdmin();
  const db = await supabaseServer();
  const [{ data: labels }, { data: members }] = await Promise.all([
    db.from("labels").select("id, name, color, restricted, alias, label_access(member_id)").order("name"),
    db.from("members").select("id, name, email, role").eq("active", true).order("name"),
  ]);
  const rows = (labels ?? []) as Row[];
  const groups = rows.filter((l) => l.alias);
  const plain = rows.filter((l) => !l.alias);
  const everyone = (members ?? []) as Member[];

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">Admin</p>
        <h1 className="page-title">Groups &amp; labels</h1>
      </div>

      {taken !== undefined && (
        <p role="alert" className="border border-red-800 bg-red-50 p-3 text-sm text-red-900">
          {a
            ? <>The name &ldquo;{taken}&rdquo; or the address {aliasAddress(a)} is already used by a member, group, label or old conversation. Pick another.</>
            : <>There&apos;s already a group or label called &ldquo;{taken}&rdquo;. Pick another name.</>}
        </p>
      )}
      {bad !== undefined && (
        <p role="alert" className="border border-red-800 bg-red-50 p-3 text-sm text-red-900">
          &ldquo;{bad}&rdquo; can&apos;t be an address. Use letters, numbers, single dots, dashes or underscores, don&apos;t end with a dot, and don&apos;t use a reserved name like info or admin.
        </p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Groups</h2>
        <p className="text-sm text-muted">
          A group has its own email address that its members share. They can read its conversations, start new ones from
          it, and get notified when mail arrives. While it&apos;s <strong>restricted</strong>, only its members and admins
          see its conversations; otherwise everyone does.
        </p>
        <form action={createGroup} className="card flex flex-col gap-3 p-4 text-sm">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 font-semibold">
              Name
              <input name="name" required placeholder="EduQuality" className="field py-1.5" />
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              Address
              <span className="flex items-center gap-1">
                <input
                  name="alias" required placeholder="eduquality" autoCapitalize="none"
                  pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{0,30}" className="field w-36 py-1.5"
                />
                <span className="font-normal text-muted">@{mailDomain()}</span>
              </span>
            </label>
            <ColorField />
          </div>
          <MemberBoxes legend="Members" members={everyone} />
          <label className="flex items-center gap-1">
            <input type="checkbox" name="restricted" defaultChecked /> Restricted to members and admins
          </label>
          <SubmitButton pendingText="Creating…" className="btn btn-primary self-start">Create group</SubmitButton>
        </form>
        {groups.length > 0 && (
          <ul className="flex flex-col gap-3">
            {groups.map((l) => <LabelCard key={l.id} label={l} members={everyone} />)}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl font-bold">Labels</h2>
        <p className="text-sm text-muted">
          Anyone can put a normal label on a thread. A <strong>restricted</strong> label hides its threads from everyone
          except the members ticked below, and with nobody ticked only admins see them. Admins see everything, and
          they&apos;re the only ones who can add or remove a restricted label.
        </p>
        <form action={createLabel} className="card flex flex-wrap items-end gap-3 p-4">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Name
            <input name="name" required className="field py-1.5" />
          </label>
          <ColorField />
          <label className="flex items-center gap-1 pb-1.5 text-sm">
            <input type="checkbox" name="restricted" /> Restricted
          </label>
          <SubmitButton pendingText="Creating…" className="btn btn-primary">Create label</SubmitButton>
        </form>
        <ul className="flex flex-col gap-3">
          {plain.map((l) => <LabelCard key={l.id} label={l} members={everyone.filter((m) => m.role !== "admin")} />)}
        </ul>
      </section>
    </div>
  );
}

function ColorField() {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold">
      Color
      <select name="color" className="field py-1.5">
        {COLORS.map((c) => <option key={c}>{c}</option>)}
      </select>
    </label>
  );
}

function MemberBoxes({ legend, members, ticked = [] }: { legend: string; members: Member[]; ticked?: string[] }) {
  return (
    <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
      <legend className="mb-1 text-muted">{legend}</legend>
      {members.length === 0 && <span className="text-muted">No non-admin members.</span>}
      {members.map((m) => (
        <label key={m.id} className="flex items-center gap-1">
          <input type="checkbox" name="memberId" value={m.id} defaultChecked={ticked.includes(m.id)} />
          {m.name || m.email}
          {m.role === "admin" && <span className="text-xs text-muted">(admin)</span>}
        </label>
      ))}
    </fieldset>
  );
}

function LabelCard({ label: l, members }: { label: Row; members: Member[] }) {
  const allowed = l.label_access.map((a) => a.member_id);
  return (
    <li className="card p-4 text-sm">
      {/* key: remount with saved values; React resets uncontrolled forms to first-render defaults */}
      <form key={`${l.restricted}:${allowed.join()}`} action={saveLabelAccess} className="flex flex-col gap-2">
        <input type="hidden" name="id" value={l.id} />
        <div className="flex flex-wrap items-center gap-3">
          <LabelChip label={l} />
          {l.alias && <strong className="break-all">{aliasAddress(l.alias)}</strong>}
          <label className="flex items-center gap-1">
            <input type="checkbox" name="restricted" defaultChecked={l.restricted} /> Restricted
          </label>
        </div>
        <MemberBoxes legend={l.alias ? "Members" : "Members who can see restricted threads"} members={members} ticked={allowed} />
        <button className="self-start btn btn-secondary">Save</button>
      </form>
      {/* Deleting takes the label off every thread and can't be undone, so it needs a second click. */}
      <details className="mt-3 border-t border-ink/15 pt-3">
        <summary className="cursor-pointer font-semibold text-red-700">Delete {l.alias ? "group" : "label"}…</summary>
        <form action={deleteLabel} className="mt-2 flex flex-col gap-2">
          <input type="hidden" name="id" value={l.id} />
          <p>
            This takes &ldquo;{l.name}&rdquo; off every thread and can&apos;t be undone.
            {l.restricted && " Threads it hides become visible to every member."}
            {l.alias && ` Mail to ${aliasAddress(l.alias)} then goes to the shared inbox if the address has old conversations, and is dropped if it has none. A new group can't reuse an address that has old conversations.`}
          </p>
          <button className="btn btn-secondary self-start text-red-700">Delete {l.name}</button>
        </form>
      </details>
    </li>
  );
}
