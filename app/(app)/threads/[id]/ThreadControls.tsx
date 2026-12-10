import Link from "next/link";
import { LabelChip, type Label } from "@/components/LabelChip";
import { SubmitButton } from "@/components/SubmitButton";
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
    <aside className="card flex h-fit flex-col gap-5 p-5 text-sm md:sticky md:top-6">
      <form action={setThreadStatus} className="flex flex-col gap-1">
        <input type="hidden" name="threadId" value={threadId} />
        <span className="eyebrow">Status</span>
        <div className="flex gap-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              name="status"
              value={s}
              aria-pressed={s === status}
              className={`tab border capitalize ${s === status ? "tab-on border-ink" : "border-ink/20"}`}
            >
              {s}
            </button>
          ))}
        </div>
      </form>

      <div className="flex flex-col gap-1">
        <span className="eyebrow">Labels</span>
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
                {/* Applied labels show as chips with ×, the others as dashed "+ name"; the state is in aria-pressed, not only color. */}
                <button
                  disabled={!editable}
                  aria-pressed={on}
                  title={on ? (editable ? `Remove ${l.name}` : "Only admins can remove restricted labels") : `Add ${l.name}`}
                  className="py-0.5"
                >
                  {on ? (
                    <>
                      <LabelChip label={l} />
                      {editable && <span className="ml-0.5 text-xs" aria-hidden>×</span>}
                    </>
                  ) : (
                    <span className="rounded-full border border-dashed border-ink/60 px-2 py-0.5 text-xs font-semibold text-ink-2 hover:border-ink hover:text-ink">
                      <span aria-hidden>+ </span>{l.name}
                    </span>
                  )}
                </button>
              </form>
            );
          })}
          {labels.length === 0 && <span className="text-muted">No labels yet.</span>}
        </div>
      </div>

      {/* key: remount with fresh defaults after save; React resets uncontrolled forms to their first render otherwise */}
      <form key={assigned.join()} action={setAssignees} className="flex flex-col gap-1">
        <input type="hidden" name="threadId" value={threadId} />
        <fieldset className="flex flex-col gap-1">
          <legend className="eyebrow mb-1">Assigned to</legend>
          {assignable.map((m) => (
            <label key={m.id} className="flex items-center gap-2">
              <input type="checkbox" name="memberId" value={m.id} defaultChecked={assigned.includes(m.id)} />
              {label(m)}
            </label>
          ))}
        </fieldset>
        <SubmitButton pendingText="Saving…" className="self-start btn btn-secondary">Save assignees</SubmitButton>
      </form>

      <form key={`${contact.stage}:${contact.owner_id}`} action={updateContact} className="flex flex-col gap-2">
        <input type="hidden" name="contactId" value={contact.id} />
        <label className="flex flex-col gap-1">
          <span className="eyebrow">Contact stage</span>
          <select name="stage" defaultValue={contact.stage} className="field py-1.5">
            {STAGES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="eyebrow">Contact owner</span>
          <select name="ownerId" defaultValue={contact.owner_id ?? ""} className="field py-1.5">
            <option value="">Nobody</option>
            {members.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}
          </select>
        </label>
        <SubmitButton pendingText="Saving…" className="self-start btn btn-secondary">Save contact</SubmitButton>
        <Link href={`/contacts/${contact.id}`} className="font-semibold text-sage-dark hover:underline">Contact details →</Link>
      </form>
    </aside>
  );
}
