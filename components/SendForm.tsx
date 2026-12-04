"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import type { ScanResult } from "@/lib/scan-rules";

export type FormState = {
  error?: string;
  sent?: boolean;
  scan?: ScanResult;
  needs?: "confirm" | "admin";
  confirmToken?: string; // ties "send anyway" to the exact text that was scanned
};

// Shared by reply and compose.
// - Submits manually so a failed or flagged send keeps the draft (React clears <form action> forms after every action).
// - Shows the safety scan's findings and, when allowed, a "send anyway" checkbox.
// - Disables the button while sending so a double-click can't send twice.
export function SendForm({
  action,
  children,
  submitLabel = "Send",
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.sent) ref.current?.reset();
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
        <div role="alert" className={`flex flex-col gap-2 rounded p-3 text-sm ${blocked ? "bg-red-50 text-red-900" : "bg-amber-50 text-amber-900"}`}>
          <p className="font-medium">{state.error}</p>
          {state.scan && state.scan.findings.length > 0 && (
            <ul className="list-disc pl-5">
              {state.scan.findings.map((f, i) => (
                <li key={i}>
                  <span className="font-medium">{f.category}</span>
                  {f.excerpt && <> (<code>{f.excerpt}</code>)</>}: {f.reason}
                </li>
              ))}
            </ul>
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
      {state.sent && <p role="status" className="text-sm text-green-700">Sent.</p>}

      <button disabled={pending} className="self-start rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50">
        {pending ? "Checking and sending…" : submitLabel}
      </button>
    </form>
  );
}
