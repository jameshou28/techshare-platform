import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/SubmitButton";
import { resetNotifyEmail, startNotifyEmail } from "./actions";
import { CONFIRM_LINK_HOURS } from "@/lib/enums";

type Search = Promise<{ sent?: string; confirmed?: string; saved?: string; error?: string }>;

const ERRORS: Record<string, string> = {
  email: "Enter one plain email address, like you@gmail.com.",
  link: "That confirmation link has expired or was already used. Send a new one.",
  send: "Couldn't send the confirmation email. Try again.",
  save: "Couldn't save that. Try again.",
};

export default function SettingsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <p className="eyebrow">Your account</p>
        <h1 className="page-title">Settings</h1>
      </div>
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <Notifications searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Notifications({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const me = await requireMember();
  // RLS: a member only reads their own row.
  const { data: prefs } = await (await supabaseServer())
    .from("notify_prefs")
    .select("email, pending_email, token_expires_at")
    .eq("member_id", me.id)
    .maybeSingle();
  const personal = prefs?.email as string | null | undefined;
  const pending = prefs?.pending_email && new Date(prefs.token_expires_at) > new Date() ? (prefs.pending_email as string) : null;

  return (
    <section className="card flex flex-col gap-4 p-6 text-sm">
      <h2 className="font-display text-xl font-bold">Notifications</h2>
      <p>
        Emails about your threads (new replies, a teammate&apos;s email, being assigned) go to{" "}
        <strong>{personal ?? me.email}</strong>
        {personal ? "." : ", your sign-in address."} Each thread stays in one email conversation.
      </p>

      {sp.error && (
        <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">{ERRORS[sp.error] ?? ERRORS.save}</p>
      )}
      {sp.confirmed && <p role="status" className="border border-sage-dark bg-sage-light/50 p-3">Confirmed. Notifications now go to {personal}.</p>}
      {sp.saved && <p role="status" className="border border-sage-dark bg-sage-light/50 p-3">Saved. Notifications go to your sign-in address.</p>}
      {pending && (
        <p role="status" className="border border-sage-dark bg-sage-light/50 p-3">
          We sent a link to <strong>{pending}</strong>. Click it within {CONFIRM_LINK_HOURS} hours to switch. Until then nothing changes.
        </p>
      )}

      <form action={startNotifyEmail} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 font-semibold">
          Send them to another address
          <input name="email" type="email" required autoComplete="email" className="field w-72" placeholder="you@gmail.com" />
        </label>
        <SubmitButton pendingText="Sending…" className="btn btn-primary">Send confirmation link</SubmitButton>
      </form>
      {(personal || pending) && (
        <form action={resetNotifyEmail}>
          <button className="font-semibold underline underline-offset-4 hover:no-underline">
            {personal ? "Use my sign-in address instead" : "Cancel the change"}
          </button>
        </form>
      )}
    </section>
  );
}
