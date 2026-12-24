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
  const [{ data: contacts }, { data: groups }, { data: senders }] = await Promise.all([
    supabase.from("contacts").select("email, org_name").eq("opted_out", false).order("updated_at", { ascending: false }).limit(500),
    supabase.from("labels").select("name, alias, label_access(member_id)").not("alias", "is", null).order("name"),
    // Admins can send from anyone's address (lib/outbound.ts sendAs).
    isAdmin ? supabase.from("members").select("name, email, alias").eq("active", true).not("alias", "is", null).order("name") : Promise.resolve({ data: [] }),
  ]);
  // From: your own address first, then your groups' (every group, for admins), then the rest an admin may use.
  const shared = { value: "", label: `The TechShare Project <${outreachAddress()}> (shared)` };
  const address = (name: string, alias: string) => ({ value: alias, label: `${name} <${aliasAddress(alias)}>` });
  const myGroups = (groups ?? []).filter((g) => isAdmin || g.label_access.some((a) => a.member_id === me.id));
  const from = [
    me.alias ? address(me.name || me.email, me.alias) : shared,
    ...myGroups.map((g) => address(g.name, g.alias!)),
    ...(senders ?? []).filter((m) => m.alias !== me.alias).map((m) => address(m.name || m.email, m.alias!)),
    ...(isAdmin && me.alias ? [shared] : []),
  ];
  return (
    <SendForm
      action={composeAction}
      submitLabel={needsApproval ? "Send for approval" : "Send"}
      pendingLabel={needsApproval ? "Checking…" : undefined}
    >
      {from.length > 1 && (
        <label className="flex flex-col gap-1 text-sm font-semibold">
          From
          <select name="from" defaultValue={me.alias ?? ""} className="field">
            {from.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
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
        {from.length === 1 && `Sent from ${me.alias ? aliasAddress(me.alias) : outreachAddress()}. `}
        Your signature is added automatically.
        {myGroups.length > 0 && " From a group's address, the recipient sees the group's name and the group shares the conversation."}
        {isAdmin && " From another member's address, the email carries their name and signature and the conversation becomes theirs."}
        {" "}Separate several addresses with commas. The first To is the contact this conversation belongs to.
        {needsApproval && " An admin checks it before it goes out."}
      </p>
    </SendForm>
  );
}
