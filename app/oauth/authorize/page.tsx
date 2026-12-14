import { requireMember } from "@/lib/auth";
import { issuer, resolveClient } from "@/lib/oauth-server";
import { decide } from "./actions";

// Loads per-user data before showing anything (no Loading fallback; see app/(app)/layout.tsx).
export const instant = false;

type Search = Promise<Record<string, string | undefined>>;

// Where an AI app (claude.ai, Claude Desktop…) sends you to connect to TechShare Outreach. Signed-out visitors
// are sent to /login first and brought back here (proxy.ts + /auth/confirm).
export default async function AuthorizePage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const me = await requireMember();
  const client = sp.client_id ? await resolveClient(sp.client_id) : null;
  const problem =
    sp.error === "client" || !client ? "This app isn't recognized, or it's not allowed to connect."
    : !sp.redirect_uri || !client.redirectUris.includes(sp.redirect_uri) ? "This app asked to send you somewhere it isn't registered for."
    : sp.response_type !== "code" || sp.code_challenge_method !== "S256" || !sp.code_challenge ? "This app's connection request is incomplete."
    : sp.resource && sp.resource !== `${issuer()}/api/mcp` ? "This app asked for access to something else."
    : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper p-6">
      <div className="card flex w-full max-w-md flex-col gap-5 p-8 text-sm">
        <div className="flex items-center gap-2 font-display text-lg font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={28} height={28} />
          TechShare Outreach
        </div>
        {problem || !client ? (
          <>
            <h1 className="font-display text-2xl font-bold">Can&apos;t connect</h1>
            <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">{problem}</p>
          </>
        ) : (
          <>
            <h1 className="font-display text-2xl font-bold">Connect {client.name}?</h1>
            <p>
              <strong>{client.name}</strong> wants to work in TechShare Outreach as you ({me.name || me.email}). It could read and
              sort threads, update contacts, and send emails signed with your name.
            </p>
            <p className="text-muted">
              Its first email waits for an admin&apos;s OK, and the safety scan checks every one. You can disconnect it anytime under
              Settings → AI agents. After you choose, you&apos;ll go back to <strong>{new URL(sp.redirect_uri!).host}</strong>.
            </p>
            <form action={decide} className="flex flex-wrap gap-3">
              {(["client_id", "redirect_uri", "state", "code_challenge"] as const).map((k) => (
                <input key={k} type="hidden" name={k} value={sp[k] ?? ""} />
              ))}
              <button name="allow" value="yes" className="btn btn-primary">Allow</button>
              <button name="allow" value="no" className="btn btn-secondary">Deny</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
