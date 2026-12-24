"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { ScanResult } from "@/lib/scan-rules";

export type FormState = {
  error?: string;
  sent?: boolean;
  queued?: boolean; // waiting for an admin's approval
  scan?: ScanResult;
  needs?: "confirm" | "admin" | "existing";
  confirmToken?: string; // ties "send anyway" to the exact text that was scanned
  existing?: { threadId: string | null; subject: string | null; lastMessageAt: string }; // already emailed this person
};

// Shared by reply and compose.
// - Submits manually so a failed or flagged send keeps the draft (React clears <form action> forms after every action).
// - Shows the safety scan's findings and, when allowed, a "send anyway" checkbox.
// - Disables the button while sending so a double-click can't send twice.
export function SendForm({
  action,
  children,
  submitLabel = "Send",
  pendingLabel = "Checking and sending…",
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.sent || state.queued) ref.current?.reset();
  }, [state]);

  const blocked = state.scan?.verdict === "block";

  return (
    <form
      ref={ref}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => dispatch(fd));
      }}
      className="flex flex-col gap-3"
    >
      {children}

      {state.error && (
        <div role="alert" className={`flex flex-col gap-2 border p-3 text-sm ${blocked ? "border-red-800 bg-red-50 text-red-900" : "border-amber-700 bg-amber-50 text-amber-900"}`}>
          <p className="font-bold">{state.error}</p>
          {state.scan && state.scan.findings.length > 0 && (
            <ul className="list-disc pl-5">
              {state.scan.findings.map((f, i) => (
                <li key={i}>
                  <span className="font-semibold">{f.category}</span>
                  {f.excerpt && <> (<code>{f.excerpt}</code>)</>}: {f.reason}
                </li>
              ))}
            </ul>
          )}
          {state.needs === "existing" && state.existing && (
            <>
              <p>
                Last conversation: {state.existing.subject === null ? "one you can't see" : <>&ldquo;{state.existing.subject || "(no subject)"}&rdquo;</>}, {new Date(state.existing.lastMessageAt).toLocaleDateString()}.{" "}
                {state.existing.threadId && <Link href={`/threads/${state.existing.threadId}`} className="font-semibold underline">Open it</Link>}
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="allowExisting" />
                Start a new conversation anyway
              </label>
            </>
          )}
          {state.needs === "confirm" && (
            // key: a new scan result starts unticked, so an old tick can't carry over to edited text
            <label key={state.confirmToken} className="flex items-center gap-2">
              <input type="hidden" name="confirmToken" value={state.confirmToken ?? ""} />
              <input type="checkbox" name="confirm" />
              {blocked ? "Override the block as an admin and send" : "I've checked this. Send anyway"}
            </label>
          )}
        </div>
      )}
      {state.sent && <p role="status" className="text-sm font-semibold text-sage-dark">Sent.</p>}
      {state.queued && (
        <p role="status" className="text-sm font-semibold text-sage-dark">Sent for approval. An admin will check it before it goes out.</p>
      )}

      <button disabled={pending} className="self-start btn btn-primary">
        {pending ? pendingLabel : submitLabel}
      </button>
    </form>
  );
}
