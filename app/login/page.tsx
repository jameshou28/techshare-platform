import { Suspense } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { signInWithEmail, signInWithGoogle } from "./actions";

const ERRORS: Record<string, string> = {
  not_invited: "That account hasn't been invited. Ask a TechShare admin for access.",
  not_member: "Your access has been removed or not set up yet. Ask a TechShare admin.",
  oauth: "Couldn't start Google sign-in. Try again.",
  callback: "Sign-in link expired or was already used. Try again.",
  email: "Enter a valid email address.",
};

type Params = Promise<{ error?: string; sent?: string }>;

// Only the status banner depends on the URL, so the rest of the page prerenders.
async function Banner({ searchParams }: { searchParams: Params }) {
  const { error, sent } = await searchParams;
  return (
    <>
      {error && (
        <p role="alert" className="border border-red-800 bg-red-50 p-3 text-sm text-red-900">
          {ERRORS[error] ?? "Something went wrong. Try again."}
        </p>
      )}
      {sent && (
        <p role="status" className="border border-sage-dark bg-sage-light/50 p-3 text-sm text-ink">
          If that email has been invited, a sign-in link is on its way.
        </p>
      )}
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="grid min-h-screen bg-paper md:grid-cols-[1.2fr_1fr]">
      <section className="flex flex-col justify-between gap-12 border-b border-ink bg-sage p-8 md:border-r md:border-b-0 md:p-14">
        <div className="flex items-center gap-2 font-display text-lg font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={28} height={28} />
          The TechShare Project
        </div>
        <h1 className="font-display text-5xl leading-[1.05] font-extrabold tracking-tight text-ink/75 md:text-7xl">
          Outreach,{" "}
          <span className="bg-sage-light px-2 text-ink">together.</span>
        </h1>
        <p className="max-w-md text-ink">
          The shared inbox for TechShare&apos;s outreach team. Invite only: ask a TechShare admin if you need access.
        </p>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="card flex w-full max-w-sm flex-col gap-5 p-8">
          <div>
            <p className="eyebrow">Outreach inbox</p>
            <h2 className="font-display text-3xl font-bold tracking-tight">Sign in</h2>
          </div>
          <Suspense>
            <Banner searchParams={searchParams} />
          </Suspense>

          <form action={signInWithGoogle}>
            <SubmitButton pendingText="Opening Google…" className="btn btn-primary w-full py-2.5">Sign in with Google</SubmitButton>
          </form>

          <div className="flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />or get a link by email<span className="h-px flex-1 bg-line" />
          </div>

          <form action={signInWithEmail} className="flex flex-col gap-2">
            <label htmlFor="email" className="text-sm font-semibold">Email</label>
            <input id="email" name="email" type="email" required autoComplete="email" className="field" />
            <SubmitButton pendingText="Sending…" className="btn btn-secondary py-2">Email me a link</SubmitButton>
          </form>
        </div>
      </section>
    </main>
  );
}
