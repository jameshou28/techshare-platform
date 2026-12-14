"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { tokenHash } from "@/lib/notify-rules";
import { issuer, resolveClient } from "@/lib/oauth-server";
import { supabaseAdmin } from "@/lib/supabase/server";

// The member's answer on the Allow page. Everything is checked again here: the page's hidden fields come back
// from the browser.
export async function decide(formData: FormData) {
  const me = await requireMember();
  const f = (k: string) => String(formData.get(k) ?? "");
  const client = await resolveClient(f("client_id"));
  const redirectUri = f("redirect_uri");
  if (!client || !client.redirectUris.includes(redirectUri)) redirect("/oauth/authorize?error=client");

  const back = new URL(redirectUri);
  if (f("state")) back.searchParams.set("state", f("state"));
  back.searchParams.set("iss", issuer());
  if (formData.get("allow") !== "yes") {
    back.searchParams.set("error", "access_denied");
    redirect(back.toString());
  }

  const code = randomBytes(32).toString("base64url");
  const { error } = await supabaseAdmin().from("oauth_codes").insert({
    code_hash: tokenHash(code),
    client_id: client.clientId,
    client_name: client.name,
    member_id: me.id,
    redirect_uri: redirectUri,
    code_challenge: f("code_challenge"),
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (error) back.searchParams.set("error", "server_error");
  else back.searchParams.set("code", code);
  redirect(back.toString());
}
