"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { requestAccess, type RequestState } from "./actions";

export function RequestForm() {
  const [state, action] = useActionState<RequestState, FormData>(requestAccess, {});
  if (state.done) {
    return (
      <p role="status" className="border border-sage-dark bg-sage-light/50 p-3 text-sm">
        Thanks! An admin will look at your request. If it&apos;s approved, you&apos;ll get an email with a link to sign in.
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3 text-sm">
      {state.error && <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">{state.error}</p>}
      <label className="flex flex-col gap-1 font-semibold">
        Your name
        <input name="name" required maxLength={80} autoComplete="name" className="field" />
      </label>
      <label className="flex flex-col gap-1 font-semibold">
        Email
        <input name="email" type="email" required autoComplete="email" className="field" />
      </label>
      <label className="flex flex-col gap-1 font-semibold">
        Anything we should know? (optional)
        <textarea name="note" maxLength={500} rows={3} className="field" placeholder="I'm a volunteer with the Newark chapter…" />
      </label>
      {/* Bots fill every field; people never see this one. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      <SubmitButton pendingText="Sending…" className="btn btn-primary py-2.5">Send request</SubmitButton>
    </form>
  );
}
