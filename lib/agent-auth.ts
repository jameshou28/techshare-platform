import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Member } from "./auth.ts";
import { tokenHash } from "./notify-rules.ts";
import { supabaseAdmin } from "./supabase/server.ts";

// Personal access tokens for volunteers' AI agents (/api/mcp). Only the sha256 is stored (api_tokens).
export const newAgentToken = () => `tsa_${randomBytes(32).toString("base64url")}`;

export type AgentSession = { db: SupabaseClient; me: Member; tokenId: string; trusted: boolean };

// One Supabase session per token per server instance, reused until shortly before it expires.
// ponytail: in-memory per instance; each cold instance signs in once.
const sessions = new Map<string, { session: AgentSession; expiresAt: number }>();

// The token's member, working under that member's own Supabase session: the agent gets exactly what the member
// gets (RLS, restricted labels, their approval setting). null for an unknown or revoked token, or a member who
// was deactivated.
export async function agentSession(token: string): Promise<AgentSession | null> {
  const hash = tokenHash(token);
  const admin = supabaseAdmin();
  const { data: row } = await admin
    .from("api_tokens")
    .select("id, trusted_at, member:members!inner(id, email, name, role, needs_approval, alias, active, user_id)")
    .eq("token_hash", hash)
    .maybeSingle();
  const m = row?.member as unknown as (Member & { active: boolean; user_id: string | null }) | undefined;
  // Checked on every call, so revoking a token or deactivating the member takes effect at once.
  if (!row || !m?.active || !m.user_id) {
    sessions.delete(hash);
    return null;
  }

  const cached = sessions.get(hash);
  const me: Member = { id: m.id, email: m.email, name: m.name, role: m.role, needs_approval: m.needs_approval, alias: m.alias };
  const trusted = !!row.trusted_at; // re-read every call: an admin approving its first email trusts it at once
  if (cached && cached.expiresAt > Date.now()) return { ...cached.session, me, trusted };

  // A real session for the member, made server-side: an admin-generated sign-in link (nothing is emailed),
  // verified on the spot.
  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email: m.email });
  if (linkErr || !link.properties?.hashed_token) throw new Error(`agent sign-in failed: ${linkErr?.message ?? "no link"}`);
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: otpErr } = await anon.auth.verifyOtp({ type: "email", token_hash: link.properties.hashed_token });
  if (otpErr || !auth.session) throw new Error(`agent sign-in failed: ${otpErr?.message ?? "no session"}`);

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  });
  const session = { db, me, tokenId: row.id as string, trusted };
  sessions.set(hash, { session, expiresAt: (auth.session.expires_at ?? 0) * 1000 - 120_000 });
  await admin.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return session;
}
