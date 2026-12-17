import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SendForm } from "@/components/SendForm";
import { composeAction } from "../send-actions";
import { aliasAddress, outreachAddress } from "@/lib/outbound";
import { CopyFields } from "@/components/CopyFields";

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
  const supabase = await supabaseServer();
  const isAdmin = me.role === "admin";
  const [{ data: contacts }, { data: senders }] = await Promise.all([
    supabase.from("contacts").select("email, org_name").eq("opted_out", false).order("updated_at", { ascending: false }).limit(500),
    // Admins can send from anyone's address (lib/outbound.ts sendAs).
    isAdmin ? supabase.from("members").select("name, email, alias").eq("active", true).not("alias", "is", null).order("name") : Promise.resolve({ data: [] }),
  ]);
  return (
    <SendForm
      action={composeAction}
      submitLabel={needsApproval ? "Send for approval" : "Send"}
      pendingLabel={needsApproval ? "Checking…" : undefined}
    >
      {isAdmin && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          From
          <select name="from" defaultValue={me.alias ?? ""} className="field">
            {(senders ?? []).map((m) => (
              <option key={m.alias} value={m.alias!}>{m.name || m.email} &lt;{aliasAddress(m.alias!)}&gt;</option>
            ))}
            <option value="">The TechShare Project &lt;{outreachAddress()}&gt; (shared)</option>
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-semibold">
        To
        {/* multiple: the browser accepts and checks a comma-separated list. The first address is the contact. */}
        <input name="to" type="email" multiple required className="field" placeholder="name@org.org" list="contact-emails" autoComplete="off" />
        <datalist id="contact-emails">
          {(contacts ?? []).map((c) => <option key={c.email} value={c.email} label={c.org_name ?? undefined} />)}
        </datalist>
      </label>
      <CopyFields />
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
        {isAdmin
          ? "From someone else's address, the email carries their name and signature and the conversation becomes theirs."
          : `Sent from ${me.alias ? aliasAddress(me.alias) : outreachAddress()}. Your signature is added automatically.`}
        {" "}Separate several addresses with commas. The first To is the contact this conversation belongs to.
        {needsApproval && " An admin checks it before it goes out."}
      </p>
    </SendForm>
  );
}
