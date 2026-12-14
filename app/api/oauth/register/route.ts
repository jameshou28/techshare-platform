import { randomBytes } from "node:crypto";
import { allowedRedirect } from "@/lib/oauth";
import { cors, json, oauthError } from "@/lib/oauth-server";
import { supabaseAdmin } from "@/lib/supabase/server";

// RFC 7591 dynamic client registration. Public clients only (PKCE, no secret), and every redirect URI must be on
// the allow-list, so registering grants nothing by itself: a member still has to click Allow.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { client_name?: unknown; redirect_uris?: unknown } | null;
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 10) return oauthError("invalid_redirect_uri", "Give one to ten redirect_uris.");
  const bad = uris.find((u) => !allowedRedirect(u));
  if (bad) return oauthError("invalid_redirect_uri", `Redirect URI not allowed: ${bad}`);
  const name = (typeof body?.client_name === "string" && body.client_name.trim()) || "AI agent";

  const client = { client_id: `tsc_${randomBytes(16).toString("base64url")}`, client_name: name.slice(0, 80), redirect_uris: uris };
  const { error } = await supabaseAdmin().from("oauth_clients").insert(client);
  if (error) return oauthError("server_error", "Couldn't register the client.", 500);
  return json({
    ...client,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
    client_id_issued_at: Math.floor(Date.now() / 1000),
  }, 201);
}
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
