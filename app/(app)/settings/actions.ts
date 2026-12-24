"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { mailDomain } from "@/lib/alias";
import { isEmail } from "@/lib/compose";
import { sendConfirmation } from "@/lib/notify";
import { tokenHash } from "@/lib/notify-rules";
import { check, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { newAgentToken } from "@/lib/agent-auth";
import { revalidatePath } from "next/cache";
import { CONFIRM_LINK_HOURS } from "@/lib/enums";

// Writes use the service role, always on the caller's own row: members can't write notify_prefs
// (0006_notify_email.sql), so a new address only takes effect once its inbox clicks the emailed link.


export async function startNotifyEmail(formData: FormData) {
  const me = await requireMember();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!isEmail(email)) redirect("/settings?error=email");
  if (email.endsWith(`@${mailDomain()}`)) redirect("/settings?error=ours"); // it only goes to this app's inbox
  if (email === me.email) return resetNotifyEmail(); // nothing to confirm

  // ponytail: no resend throttle; a member could re-send the link to one address repeatedly. Add one if that's ever abused.
  const token = randomBytes(32).toString("base64url");
  const { error } = await supabaseAdmin().from("notify_prefs").upsert({
    member_id: me.id,
    pending_email: email,
    token_hash: tokenHash(token),
    token_expires_at: new Date(Date.now() + CONFIRM_LINK_HOURS * 3600_000).toISOString(),
  });
  if (error) redirect("/settings?error=save");
  try {
    await sendConfirmation(email, me.name || me.email, `${process.env.APP_URL}/auth/confirm-email?token=${token}`);
  } catch (e) {
    console.error(e);
    redirect("/settings?error=send");
  }
  redirect("/settings?sent=1");
}

// Back to the sign-in address; also cancels a pending change.
export async function resetNotifyEmail() {
  const me = await requireMember();
  const { error } = await supabaseAdmin()
    .from("notify_prefs")
    .upsert({ member_id: me.id, email: null, pending_email: null, token_hash: null, token_expires_at: null });
  redirect(error ? "/settings?error=save" : "/settings?saved=1");
}

// Personal access tokens for AI agents (/api/mcp). The token is returned once, for the page to show; only its
// hash is stored. Made with the service role (members can't insert api_tokens); revoked by the member under RLS.
export async function createAgentToken(_prev: { token?: string; error?: string }, formData: FormData): Promise<{ token?: string; error?: string }> {
  const me = await requireMember();
  const name = String(formData.get("name") ?? "").trim().slice(0, 60);
  if (!name) return { error: "Give it a name, like \"Claude on my laptop\"." };
  const token = newAgentToken();
  const { error } = await supabaseAdmin().from("api_tokens").insert({ member_id: me.id, name, token_hash: tokenHash(token) });
  if (error) return { error: "Couldn't create the token. Try again." };
  revalidatePath("/settings");
  return { token };
}

export async function revokeAgentToken(formData: FormData) {
  await requireMember();
  check(await (await supabaseServer()).from("api_tokens").delete().eq("id", String(formData.get("id"))));
  revalidatePath("/settings");
}

// Your display name: shown to the team and signed at the bottom of your emails. Members can't write their own
// members row (only admins can, under RLS), so the server updates just the name, on the caller's own row.
export async function setDisplayName(formData: FormData) {
  const me = await requireMember();
  const name = String(formData.get("name") ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!name) redirect("/settings?error=name");
  const { error } = await supabaseAdmin().from("members").update({ name }).eq("id", me.id);
  revalidatePath("/", "layout");
  redirect(error ? "/settings?error=save" : "/settings?named=1");
}
