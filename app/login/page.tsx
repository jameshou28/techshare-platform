import { Suspense } from "react";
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
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">
          {ERRORS[error] ?? "Something went wrong. Try again."}
        </p>
      )}
      {sent && (
        <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">
          If that email has been invited, a sign-in link is on its way.
        </p>
      )}
    </>
  );
}

export default function LoginPage({ searchParams }: { searchParams: Params }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">TechShare Outreach</h1>
      <Suspense>
        <Banner searchParams={searchParams} />
      </Suspense>

      <form action={signInWithGoogle}>
        <button className="w-full rounded border px-4 py-2 font-medium hover:bg-zinc-50">
          Sign in with Google
        </button>
      </form>

      <div className="text-center text-xs text-zinc-500">or get a link by email</div>

      <form action={signInWithEmail} className="flex flex-col gap-2">
        <label htmlFor="email" className="text-sm">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" className="rounded border px-3 py-2" />
        <button className="rounded bg-black px-4 py-2 font-medium text-white">Email me a link</button>
      </form>
    </main>
  );
}
