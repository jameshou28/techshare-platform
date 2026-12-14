import { newAgentToken } from "@/lib/agent-auth";
import { tokenHash } from "@/lib/notify-rules";
import { pkceMatches } from "@/lib/oauth";
import { cors, json, oauthError } from "@/lib/oauth-server";
import { supabaseAdmin } from "@/lib/supabase/server";

// Swaps a one-time code from the Allow page for an agent token. The token is an ordinary api_tokens row, so it
// shows under Settings → AI agents, can be revoked there, and starts untrusted (its first email waits).
// It doesn't expire; revoking it is how access ends.
export async function POST(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  const p = type.includes("application/json")
    ? new URLSearchParams(Object.entries((await req.json().catch(() => ({}))) as Record<string, string>))
    : new URLSearchParams(await req.text());
  if (p.get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type", "Only authorization_code is supported.");
  const code = p.get("code") ?? "";
  const verifier = p.get("code_verifier") ?? "";

  const db = supabaseAdmin();
  // Claim the code first (used_at was null), so a replayed code gets nothing even if two requests race.
  const { data: row } = await db
    .from("oauth_codes")
    .update({ used_at: new Date().toISOString() })
    .eq("code_hash", tokenHash(code))
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("client_id, client_name, member_id, redirect_uri, code_challenge")
    .maybeSingle();
  if (!row) return oauthError("invalid_grant", "The code is invalid, expired or already used.");
  if (p.get("client_id") && p.get("client_id") !== row.client_id) return oauthError("invalid_grant", "The code was issued to a different client.");
  if (p.get("redirect_uri") && p.get("redirect_uri") !== row.redirect_uri) return oauthError("invalid_grant", "redirect_uri doesn't match.");
  if (!pkceMatches(verifier, row.code_challenge)) return oauthError("invalid_grant", "PKCE check failed.");

  const token = newAgentToken();
  const { error } = await db.from("api_tokens").insert({ member_id: row.member_id, name: row.client_name.slice(0, 60), token_hash: tokenHash(token) });
  if (error) return oauthError("server_error", "Couldn't create the token.", 500);
  return json({ access_token: token, token_type: "Bearer" });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
