import { Suspense } from "react";
import { requireMember } from "@/lib/auth";
import { SendForm } from "@/components/SendForm";
import { composeAction } from "../send-actions";

export default function ComposePage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">Start a conversation</p>
        <h1 className="page-title">New email</h1>
      </div>
      <div className="card p-6">
        <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
          <ComposeForm />
        </Suspense>
      </div>
    </div>
  );
}

async function ComposeForm() {
  const me = await requireMember();
  const needsApproval = me.role !== "admin" && me.needs_approval;
  return (
    <SendForm
      action={composeAction}
      submitLabel={needsApproval ? "Send for approval" : "Send"}
      pendingLabel={needsApproval ? "Checking…" : undefined}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold">
        To
        <input name="to" type="email" required className="field" placeholder="name@org.org" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Organization (optional)
        <input name="orgName" className="field" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Subject
        <input name="subject" required className="field" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Message
        <textarea name="body" required rows={10} className="field" />
      </label>
      <p className="text-xs text-muted">
        Sent from the outreach address. Our mailing address and a &ldquo;reply STOP&rdquo; line are added automatically.
        {needsApproval && " An admin checks it before it goes out."}
      </p>
    </SendForm>
  );
}
