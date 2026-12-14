import { createHash } from "node:crypto";

// Pure OAuth helpers for /api/mcp's authorization server (see app/oauth and app/api/oauth). No I/O.

// Where an authorization code may be sent: Claude's own callbacks, plus loopback for desktop and CLI clients.
// Anyone can register a client, so this list is what stops a stranger's app from collecting tokens via a
// look-alike Allow link. ponytail: add hosts here if another hosted agent needs to connect.
const ALLOWED_HOSTS = new Set(["claude.ai", "claude.com"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function allowedRedirect(uri: string): boolean {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname)) return true;
  return u.protocol === "http:" && LOOPBACK.has(u.hostname);
}

// A client metadata document URL (CIMD) we're willing to fetch: https on an allowed host, with a path.
export function cimdClientId(clientId: string): URL | null {
  try {
    const u = new URL(clientId);
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname) && u.pathname !== "/" ? u : null;
  } catch {
    return null;
  }
}

// PKCE S256: base64url(sha256(verifier)) must equal the challenge sent to /oauth/authorize.
export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  return createHash("sha256").update(verifier).digest("base64url") === challenge;
}
