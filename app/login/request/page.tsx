import Link from "next/link";
import { RequestForm } from "./RequestForm";
import { outreachAddress } from "@/lib/outbound";

export default function RequestAccessPage() {
  return (
    <div className="card flex w-full max-w-sm flex-col gap-5 p-8">
      <div>
        <p className="eyebrow">Outreach inbox</p>
        <h2 className="font-display text-3xl font-bold tracking-tight">Ask to join</h2>
      </div>
      <p className="text-sm">Tell us who you are. Members get their own TechShare email address to reach out from. An admin will review your request, and you&apos;ll get an email once you&apos;re in.</p>
      <RequestForm domain={outreachAddress().split("@")[1]} />
      <p className="text-sm text-muted">
        Already a member? <Link href="/login" className="font-semibold text-ink underline underline-offset-4">Sign in</Link>
      </p>
    </div>
  );
}
