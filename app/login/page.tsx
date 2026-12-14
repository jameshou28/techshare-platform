import Link from "next/link";
import { Suspense } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { signInWithEmail } from "./actions";

const ERRORS: Record<string, string> = {
  not_member: "Your access has been removed or not set up yet. Ask a TechShare admin.",
  callback: "Sign-in link expired or was already used. Try again.",
  email: "Enter a valid email address.",
};

type Params = Promise<{ error?: string; sent?: string; next?: string }>;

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
          If that email belongs to a member, a sign-in link is on its way.
        </p>
      )}
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Params }) {
  return (
    <div className="card flex w-full max-w-sm flex-col gap-5 p-8">
      <div>
        <p className="eyebrow">Outreach inbox</p>
        <h2 className="font-display text-3xl font-bold tracking-tight">Sign in</h2>
      </div>
      <Suspense>
        <Banner searchParams={searchParams} />
      </Suspense>

      <form action={signInWithEmail} className="flex flex-col gap-2">
        <label htmlFor="email" className="text-sm font-semibold">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" className="field" />
        <Suspense>
          <NextField searchParams={searchParams} />
        </Suspense>
        <SubmitButton pendingText="Sending…" className="btn btn-primary py-2.5">Email me a link</SubmitButton>
      </form>
      <p className="text-sm text-muted">
        Not a member yet? <Link href="/login/request" className="font-semibold text-ink underline underline-offset-4">Ask to join</Link>
      </p>
    </div>
  );
}

// Carries ?next= (where the user was headed, e.g. an agent's Allow page) into the sign-in form.
async function NextField({ searchParams }: { searchParams: Params }) {
  const { next } = await searchParams;
  return next ? <input type="hidden" name="next" value={next} /> : null;
}
