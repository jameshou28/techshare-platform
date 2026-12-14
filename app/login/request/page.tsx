import Link from "next/link";
import { RequestForm } from "./RequestForm";

export default function RequestAccessPage() {
  return (
    <div className="card flex w-full max-w-sm flex-col gap-5 p-8">
      <div>
        <p className="eyebrow">Outreach inbox</p>
        <h2 className="font-display text-3xl font-bold tracking-tight">Ask to join</h2>
      </div>
      <p className="text-sm">Tell us who you are. An admin will review it, and you&apos;ll get an email once you&apos;re in.</p>
      <RequestForm />
      <p className="text-sm text-muted">
        Already a member? <Link href="/login" className="font-semibold text-ink underline underline-offset-4">Sign in</Link>
      </p>
    </div>
  );
}
