"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

// All writes go through the signed-in client, so RLS (is_admin) is the real gate.

export async function inviteMember(formData: FormData) {
  await requireAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const name = String(formData.get("name") ?? "").trim() || null;
  const role = formData.get("role") === "admin" ? "admin" : "member";
  const needs_approval = role === "member" && formData.get("needsApproval") === "on";
  if (!email.includes("@")) return;

  const supabase = await supabaseServer();
  // Re-inviting a removed person reactivates them.
  await supabase.from("members").upsert({ email, name, role, needs_approval, active: true }, { onConflict: "email" });
  revalidatePath("/admin/members");
}

export async function setActive(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return; // can't lock yourself out
  const supabase = await supabaseServer();
  await supabase.from("members").update({ active: formData.get("active") === "true" }).eq("id", id);
  revalidatePath("/admin/members");
}

export async function setRole(formData: FormData) {
  const me = await requireAdmin();
  const id = String(formData.get("id"));
  if (id === me.id) return;
  const role = formData.get("role") === "admin" ? "admin" : "member";
  const supabase = await supabaseServer();
  await supabase.from("members").update({ role }).eq("id", id);
  revalidatePath("/admin/members");
}

// Whether an admin has to OK this member's emails before they go out (lib/outbound.ts).
export async function setNeedsApproval(formData: FormData) {
  await requireAdmin();
  const supabase = await supabaseServer();
  await supabase.from("members").update({ needs_approval: formData.get("on") === "true" }).eq("id", String(formData.get("id")));
  revalidatePath("/admin/members");
}
