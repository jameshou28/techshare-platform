"use client";

import { useActionState } from "react";

export type FormState = { error?: string; sent?: boolean };

// Shared by reply and compose. Disables the button while sending so a double-click can't send twice.
export function SendForm({
  action,
  children,
  submitLabel = "Send",
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {children}
      {state.error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{state.error}</p>
      )}
      {state.sent && <p role="status" className="text-sm text-green-700">Sent.</p>}
      <button disabled={pending} className="self-start rounded bg-black px-4 py-2 text-sm text-white disabled:opacity-50">
        {pending ? "Sending…" : submitLabel}
      </button>
    </form>
  );
}
