"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { isEmail } from "@/lib/compose";
import { check, supabaseServer } from "@/lib/supabase/server";
import { notifyLater, sendWelcome } from "@/lib/notify";
import { DUPLICATE } from "@/lib/enums";
import { validAlias } from "@/lib/alias";
import { aliasAddress } from "@/lib/outbound";

// All writes go through the signed-in client, so RLS (is_admin) is the real gate. A failed write throws (check).

// Back to the plain page: an error from an earlier try is in the URL, and would stay on screen after a save that worked.
const done = () => { revalidatePath("/admin/members"); redirect("/admin/members", RedirectType.replace); };

export async function inviteMember(formData: FormData) {
  await requireAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const name = String(formData.get("name") ?? "").trim();
  const role = formData.get("role") === "admin" ? "admin" : "member";
  const needs_approval = role === "member" && formData.get("needsApproval") === "on";
  if (!isEmail(email)) return; // the form's type="email" already stops this in the browser

  const supabase = await supabaseServer();
  const { data: existing } = check(await supabase.from("members").select("id").eq("email", email).maybeSingle());
  if (existing) {
    // Re-inviting someone already listed only reactivates them (and fills in a name). Their role and approval
    // stay as they are: change those with the table's buttons, so an invite can't demote an admin by accident.
    check(await supabase.from("members").update({ active: true, ...(name ? { name } : {}) }).eq("id", existing.id));
  } else {
    check(await supabase.from("members").insert({ email, role, needs_approval, ...(name ? { name } : {}) }));
  }
  done();
}

export async function setActive(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return; // can't lock yourself out
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ active: formData.get("active") === "true" }).eq("id", id));
  done();
}

export async function setRole(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return;
  const role = formData.get("role") === "admin" ? "admin" : "member";
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ role }).eq("id", id));
  done();
}

// A member's own address (alias@<mail domain>). Empty = the shared outreach address. Filled in from the first
// name automatically (0013_member_aliases.sql); this is the admin's override.
export async function setAlias(formData: FormData) {
  await requireAdmin();
  const alias = String(formData.get("alias") ?? "").trim().toLowerCase() || null;
  if (alias && !validAlias(alias)) redirect(`/admin/members?alias=bad&a=${encodeURIComponent(alias)}`);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("members").update({ alias }).eq("id", String(formData.get("id")));
  if (error?.code === DUPLICATE) redirect(`/admin/members?alias=taken&a=${encodeURIComponent(alias!)}`);
  check({ data: null, error });
  done();
}

// Whether an admin has to OK this member's emails before they go out (lib/outbound.ts).
export async function setNeedsApproval(formData: FormData) {
  await requireAdmin();
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ needs_approval: formData.get("on") === "true" }).eq("id", String(formData.get("id"))));
  done();
}

// Join requests from /login/request. Approving adds (or reactivates) them as a member, then emails them a link to
// sign in. Rejecting sends nothing. Blocking also makes the request form quietly drop that address from now on.
export async function decideRequest(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  const decision = String(formData.get("decision"));
  const status = decision === "approve" ? "approved" : decision === "block" ? "blocked" : "rejected";
  const supabase = await supabaseServer();
  const { data: req } = check(await supabase.from("access_requests").select("email, name, status").eq("id", id).maybeSingle());
  if (!req || req.status !== "pending") return done(); // someone else already decided

  if (status === "approved") {
    // The address the admin confirmed on the request card (prefilled from the name; the field is required).
    const alias = String(formData.get("alias") ?? "").trim().toLowerCase() || null;
    if (alias && !validAlias(alias)) redirect(`/admin/members?alias=bad&a=${encodeURIComponent(alias)}`);
    const { data: existing } = check(await supabase.from("members").select("id, alias").eq("email", req.email).maybeSingle());
    // A returning member keeps the address they had.
    const { error } = existing
      ? await supabase.from("members").update({ active: true }).eq("id", existing.id)
      : await supabase.from("members").insert({ email: req.email, name: req.name, role: "member", alias });
    if (error?.code === DUPLICATE) redirect(`/admin/members?alias=taken&a=${encodeURIComponent(alias!)}`);
    check({ error });
    const address = existing ? existing.alias : alias;
    notifyLater(() => sendWelcome(req.email, req.name, address ? aliasAddress(address) : null));
  }
  check(await supabase.from("access_requests").update({ status, reviewed_by: me.id, reviewed_at: new Date().toISOString() }).eq("id", id).eq("status", "pending"));
  done();
}

// Lets a blocked address ask again (its request is kept as rejected).
export async function unblock(formData: FormData) {
  await requireAdmin();
  const supabase = await supabaseServer();
  check(await supabase.from("access_requests").update({ status: "rejected" }).eq("id", String(formData.get("id"))).eq("status", "blocked"));
  done();
}
