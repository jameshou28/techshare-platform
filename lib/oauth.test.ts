import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { allowedRedirect, cimdClientId, pkceMatches } from "./oauth.ts";

test("only Claude's callbacks and loopback may receive codes", () => {
  assert.ok(allowedRedirect("https://claude.ai/api/mcp/auth_callback"));
  assert.ok(allowedRedirect("https://claude.com/api/mcp/auth_callback"));
  assert.ok(allowedRedirect("http://localhost:33418/callback"));
  assert.ok(allowedRedirect("http://127.0.0.1:5000/cb"));
  assert.ok(!allowedRedirect("http://claude.ai/api/mcp/auth_callback"), "https only for hosted");
  assert.ok(!allowedRedirect("https://evil.com/cb"));
  assert.ok(!allowedRedirect("https://claude.ai.evil.com/cb"));
  assert.ok(!allowedRedirect("https://user@claude.ai/cb"), "no credentials");
  assert.ok(!allowedRedirect("javascript:alert(1)"));
  assert.ok(!allowedRedirect("not a url"));
});

test("metadata documents are fetched only from Claude's hosts", () => {
  assert.ok(cimdClientId("https://claude.ai/oauth/mcp-oauth-client-metadata"));
  assert.equal(cimdClientId("https://evil.com/client.json"), null);
  assert.equal(cimdClientId("https://claude.ai/"), null);
  assert.equal(cimdClientId("abc123"), null);
});

test("PKCE S256", () => {
  const verifier = "a".repeat(43) + "-._~";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  assert.ok(pkceMatches(verifier, challenge));
  assert.ok(!pkceMatches(verifier + "x", challenge));
  assert.ok(!pkceMatches("short", createHash("sha256").update("short").digest("base64url")), "verifier too short");
});
