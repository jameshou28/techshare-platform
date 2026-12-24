import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { SubmitButton } from "@/components/SubmitButton";
import { resetNotifyEmail, revokeAgentToken, setDisplayName, startNotifyEmail } from "./actions";
import { AgentTokenForm } from "./AgentTokenForm";
import { LocalTime } from "@/components/LocalTime";
import { CONFIRM_LINK_HOURS } from "@/lib/enums";
import { aliasAddress, mailDomain } from "@/lib/outbound";
import { NameField } from "@/components/NameField";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Search = Promise<{ sent?: string; confirmed?: string; saved?: string; named?: string; error?: string }>;

const ERRORS: Record<string, string> = {
  ours: "That's a TechShare address, which only comes back to this inbox. Use a personal one.",
  email: "Enter one plain email address, like you@gmail.com.",
  link: "That confirmation link has expired or was already used. Send a new one.",
  send: "Couldn't send the confirmation email. Try again.",
  save: "Couldn't save that. Try again.",
  name: "Your name can't be empty.",
};

export default function SettingsPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <p className="eyebrow">Your account</p>
        <h1 className="page-title">Settings</h1>
      </div>
      <Profile searchParams={searchParams} />
      <Notifications searchParams={searchParams} />
      <AgentTokens />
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

      {sp.error && sp.error !== "name" && (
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

// Personal access tokens for AI agents. An agent with one acts as you: it sees what you see, and its emails
// follow your approval setting and the safety scan.
async function AgentTokens() {
  const me = await requireMember();
  const { data: tokens } = await (await supabaseServer())
    .from("api_tokens")
    .select("id, name, created_at, last_used_at")
    .eq("member_id", me.id)
    .order("created_at", { ascending: false });
  return (
    <section className="card flex flex-col gap-4 p-6 text-sm">
      <h2 className="font-display text-xl font-bold">AI agents</h2>
      <p>
        Let an AI agent (Claude Code, Cursor, or anything that supports MCP) work in the inbox as you. It sees what you see
        and signs emails with your name.
        {me.role !== "admin" && me.needs_approval
          ? " Like yours, its emails wait for an admin's OK."
          : " Its first email waits for an admin's OK. After that it sends on its own, unless the safety scan flags something."}
      </p>
      <p>
        <strong>claude.ai:</strong> go to Settings → Connectors → Add custom connector, and paste{" "}
        <code className="font-mono text-xs break-all">{`${process.env.APP_URL}/api/mcp`}</code>. It asks you to sign in here and
        click Allow, so no token needed. For other agents, make a token:
      </p>
      <AgentTokenForm endpoint={`${process.env.APP_URL}/api/mcp`} />
      {(tokens ?? []).length > 0 && (
        <ul className="flex flex-col divide-y divide-line border border-line">
          {(tokens ?? []).map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <strong>{t.name}</strong>
                <span className="text-muted">
                  {" "}· created <LocalTime iso={t.created_at} />
                  {t.last_used_at ? <> · last used <LocalTime iso={t.last_used_at} /></> : " · never used"}
                </span>
              </span>
              <form action={revokeAgentToken}>
                <input type="hidden" name="id" value={t.id} />
                <SubmitButton pendingText="Revoking…" className="btn btn-secondary py-1 text-xs">Revoke</SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Profile({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const me = await requireMember();
  return (
    <section className="card flex flex-col gap-4 p-6 text-sm">
      <h2 className="font-display text-xl font-bold">Your name</h2>
      <p>It&apos;s how the team sees you, and it&apos;s the name signed at the bottom of your emails.</p>
      {sp.named && <p role="status" className="border border-sage-dark bg-sage-light/50 p-3">Saved.</p>}
      {sp.error === "name" && <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">{ERRORS.name}</p>}
      <form action={setDisplayName} className="flex flex-wrap items-end gap-2">
        {me.alias ? (
          <label className="flex flex-col gap-1 font-semibold">
            Display name
            <input name="name" required maxLength={80} defaultValue={me.name ?? ""} key={me.name ?? ""} className="field w-72" placeholder="Jamie Rivera" />
          </label>
        ) : (
          // No address yet: saving a name makes one, so show which.
          <NameField label="Display name" domain={mailDomain()} defaultValue={me.name ?? ""} className="field w-72" placeholder="Jamie Rivera" />
        )}
        <SubmitButton pendingText="Saving…" className="btn btn-primary">Save</SubmitButton>
      </form>
      <p className="text-muted">
        {me.alias
          ? <>Your address is <strong className="text-ink">{aliasAddress(me.alias)}</strong>. New conversations you start go out from it, and replies come back here. An admin can change it.</>
          : "Until you save a name, you send from the shared outreach address."}
      </p>
    </section>
  );
}
