import Link from "next/link";
import { LabelChip, type Label } from "@/components/LabelChip";
import { setAssignees, setThreadStatus, toggleThreadLabel, updateContact } from "../../manage-actions";

const STATUSES = ["open", "waiting", "done"] as const;
const STAGES = ["new", "contacted", "replied", "meeting", "partner", "declined"] as const;

type Member = { id: string; name: string | null; email: string };

// Plain forms + Server Functions: works without client JS, and each control saves on its own.
export function ThreadControls(props: {
  threadId: string;
  status: string;
  assigned: string[];
  members: Member[];
  assignable: Member[]; // members who can see this thread (restricted labels hide it from others)
  contact: { id: string; stage: string; owner_id: string | null };
  labels: Label[];
  onThread: string[];
  isAdmin: boolean;
}) {
  const { threadId, status, assigned, members, assignable, contact, labels, onThread, isAdmin } = props;
  const label = (m: Member) => m.name || m.email;

  return (
    <aside className="flex flex-col gap-4 rounded border p-4 text-sm">
      <form action={setThreadStatus} className="flex flex-col gap-1">
        <input type="hidden" name="threadId" value={threadId} />
        <span className="font-medium">Status</span>
        <div className="flex gap-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              name="status"
              value={s}
              aria-pressed={s === status}
              className={`rounded px-2 py-1 ${s === status ? "bg-black text-white" : "border hover:bg-zinc-50"}`}
            >
              {s}
            </button>
          ))}
        </div>
      </form>

      <div className="flex flex-col gap-1">
        <span className="font-medium">Labels</span>
        <div className="flex flex-wrap gap-1">
          {labels.map((l) => {
            const on = onThread.includes(l.id);
            const editable = isAdmin || !l.restricted; // RLS enforces the same rule
            if (!on && !editable) return null;
            return (
              <form key={l.id} action={toggleThreadLabel}>
                <input type="hidden" name="threadId" value={threadId} />
                <input type="hidden" name="labelId" value={l.id} />
                <input type="hidden" name="on" value={String(!on)} />
                <button
                  disabled={!editable}
                  title={on ? (editable ? `Remove ${l.name}` : "Only admins can remove restricted labels") : `Add ${l.name}`}
                  className={on ? "" : "opacity-40 hover:opacity-100"}
                >
                  <LabelChip label={l} />
                  {on && editable && <span className="ml-0.5 text-xs" aria-hidden>×</span>}
                </button>
              </form>
            );
          })}
          {labels.length === 0 && <span className="text-zinc-500">No labels yet.</span>}
        </div>
      </div>

      {/* key: remount with fresh defaults after save; React resets uncontrolled forms to their first render otherwise */}
      <form key={assigned.join()} action={setAssignees} className="flex flex-col gap-1">
        <input type="hidden" name="threadId" value={threadId} />
        <fieldset className="flex flex-col gap-1">
          <legend className="font-medium">Assigned to</legend>
          {assignable.map((m) => (
            <label key={m.id} className="flex items-center gap-2">
              <input type="checkbox" name="memberId" value={m.id} defaultChecked={assigned.includes(m.id)} />
              {label(m)}
            </label>
          ))}
        </fieldset>
        <button className="self-start rounded border px-2 py-1 hover:bg-zinc-50">Save assignees</button>
      </form>

      <form key={`${contact.stage}:${contact.owner_id}`} action={updateContact} className="flex flex-col gap-2">
        <input type="hidden" name="contactId" value={contact.id} />
        <label className="flex flex-col gap-1">
          <span className="font-medium">Contact stage</span>
          <select name="stage" defaultValue={contact.stage} className="rounded border px-2 py-1">
            {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">Contact owner</span>
          <select name="ownerId" defaultValue={contact.owner_id ?? ""} className="rounded border px-2 py-1">
            <option value="">Nobody</option>
            {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
          </select>
        </label>
        <button className="self-start rounded border px-2 py-1 hover:bg-zinc-50">Save contact</button>
        <Link href={`/contacts/${contact.id}`} className="underline">Contact details</Link>
      </form>
    </aside>
  );
}
