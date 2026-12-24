"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteThreadsForever, restoreThreads, trashThreads } from "../manage-actions";

// Admins: tick conversations and act on all of them. The rows come from the server with a "threadId" checkbox each;
// this adds select all, the count and the buttons. Native checkboxes, so the form itself holds what's ticked.
// Give it a key that changes with the rows: the ticks and the count then start over together.
export function SelectableList({ total, trash, children }: { total: number; trash: boolean; children: React.ReactNode }) {
  const [count, setCount] = useState(0);
  return (
    <form
      onChange={(e) => setCount(e.currentTarget.querySelectorAll("input[name=threadId]:checked").length)}
      onReset={() => setCount(0)} // React resets the form once an action is done
      className="flex flex-col gap-2"
    >
      <div className="sticky top-0 z-10 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 bg-paper py-1.5 text-sm">
        <label className="flex cursor-pointer items-center gap-3 py-1 pr-2 pl-5 font-semibold">
          <input
            type="checkbox"
            checked={count === total}
            ref={(el) => { if (el) el.indeterminate = count > 0 && count < total; }}
            // Runs before the form's onChange, which then counts the result.
            onChange={(e) => {
              for (const box of e.currentTarget.form!.querySelectorAll<HTMLInputElement>("input[name=threadId]")) box.checked = e.currentTarget.checked;
            }}
          />
          <span aria-live="polite">{count ? `${count} selected` : "Select all"}</span>
        </label>
        {count > 0 && <Actions trash={trash} count={count} />}
      </div>
      {children}
    </form>
  );
}

function Actions({ trash, count }: { trash: boolean; count: number }) {
  const { pending } = useFormStatus();
  if (!trash) {
    return <button formAction={trashThreads} disabled={pending} className="btn btn-secondary py-1">{pending ? "Moving…" : "Move to Trash"}</button>;
  }
  return (
    <>
      <button formAction={restoreThreads} disabled={pending} className="btn btn-secondary py-1">{pending ? "Working…" : "Restore"}</button>
      {/* Can't be undone, so it needs a second click. */}
      <details>
        <summary className="cursor-pointer font-semibold text-red-800">Delete forever…</summary>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="text-muted">Erases every message in {count === 1 ? "this conversation" : `these ${count} conversations`} for everyone. This can&apos;t be undone.</span>
          <button formAction={deleteThreadsForever} disabled={pending} className="btn border-red-800 bg-red-800 py-1 text-white">
            Delete {count} forever
          </button>
        </div>
      </details>
    </>
  );
}
