"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { isEmail } from "@/lib/compose";
import { check, supabaseServer } from "@/lib/supabase/server";

// All writes go through the signed-in client, so RLS (is_admin) is the real gate. A failed write throws (check).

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
  revalidatePath("/admin/members");
}

export async function setActive(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return; // can't lock yourself out
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ active: formData.get("active") === "true" }).eq("id", id));
  revalidatePath("/admin/members");
}

export async function setRole(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return;
  const role = formData.get("role") === "admin" ? "admin" : "member";
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ role }).eq("id", id));
  revalidatePath("/admin/members");
}

// Whether an admin has to OK this member's emails before they go out (lib/outbound.ts).
export async function setNeedsApproval(formData: FormData) {
  await requireAdmin();
  const supabase = await supabaseServer();
  check(await supabase.from("members").update({ needs_approval: formData.get("on") === "true" }).eq("id", String(formData.get("id"))));
  revalidatePath("/admin/members");
}
