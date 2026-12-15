import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SendForm } from "@/components/SendForm";
import { composeAction } from "../send-actions";
import { aliasAddress, outreachAddress } from "@/lib/outbound";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

export default function ComposePage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <p className="eyebrow">Start a conversation</p>
        <h1 className="page-title">New email</h1>
      </div>
      <div className="card p-6">
        <ComposeForm />
      </div>
    </div>
  );
}

async function ComposeForm() {
  const me = await requireMember();
  const needsApproval = me.role !== "admin" && me.needs_approval;
  // Suggestions for "To": the browser's own autocomplete over existing contacts (opted-out ones left out).
  // ponytail: newest 500 only; a search endpoint if the contact list outgrows that.
  const { data: contacts } = await (await supabaseServer())
    .from("contacts")
    .select("email, org_name")
    .eq("opted_out", false)
    .order("updated_at", { ascending: false })
    .limit(500);
  return (
    <SendForm
      action={composeAction}
      submitLabel={needsApproval ? "Send for approval" : "Send"}
      pendingLabel={needsApproval ? "Checking…" : undefined}
    >
      <label className="flex flex-col gap-1 text-sm font-semibold">
        To
        <input name="to" type="email" required className="field" placeholder="name@org.org" list="contact-emails" autoComplete="off" />
        <datalist id="contact-emails">
          {(contacts ?? []).map((c) => <option key={c.email} value={c.email} label={c.org_name ?? undefined} />)}
        </datalist>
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
        Sent from {me.alias ? aliasAddress(me.alias) : outreachAddress()}. Your signature is added automatically.
        {needsApproval && " An admin checks it before it goes out."}
      </p>
    </SendForm>
  );
}
