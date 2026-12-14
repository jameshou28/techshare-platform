import { supabaseAdmin } from "./supabase/server.ts";
import { allowedRedirect, cimdClientId } from "./oauth.ts";

// The authorization server behind /api/mcp. Issuer and endpoints all live on APP_URL.
export const issuer = () => process.env.APP_URL!;

export const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, mcp-protocol-version",
};
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...cors, "cache-control": "no-store" } });
export const oauthError = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

export type Client = { clientId: string; name: string; redirectUris: string[] };

// A client registered with us (dynamic registration), or one identified by a metadata document URL (CIMD) on an
// allowed host, fetched now. Either way, every redirect URI must be on the allow-list (lib/oauth.ts).
export async function resolveClient(clientId: string): Promise<Client | null> {
  const doc = cimdClientId(clientId);
  if (doc) {
    try {
      const res = await fetch(doc, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
      if (!res.ok) return null;
      const meta = (await res.json()) as { client_id?: string; client_name?: string; redirect_uris?: string[] };
      if (meta.client_id !== clientId || !Array.isArray(meta.redirect_uris)) return null;
      const uris = meta.redirect_uris.filter((u) => typeof u === "string" && allowedRedirect(u));
      return uris.length ? { clientId, name: String(meta.client_name || doc.hostname).slice(0, 80), redirectUris: uris } : null;
    } catch {
      return null;
    }
  }
  const { data } = await supabaseAdmin().from("oauth_clients").select("client_id, client_name, redirect_uris").eq("client_id", clientId).maybeSingle();
  return data ? { clientId: data.client_id, name: data.client_name, redirectUris: data.redirect_uris } : null;
}
