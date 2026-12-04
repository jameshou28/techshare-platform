"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";

// Admin-only through RLS (labels_admin_write, label_access_admin_write).
import { COLORS } from "@/components/LabelChip";
const done = () => { revalidatePath("/admin/labels"); revalidatePath("/inbox"); };

export async function createLabel(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const color = COLORS.find((c) => c === formData.get("color")) ?? "gray";
  if (!name) return;
  const db = await supabaseServer();
  await db.from("labels").insert({ name, color, restricted: formData.get("restricted") === "on" });
  done();
}

// Saves restricted + the access list together.
export async function saveLabelAccess(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id"));
  const want = formData.getAll("memberId").map(String);
  const db = await supabaseServer();
  await db.from("labels").update({ restricted: formData.get("restricted") === "on" }).eq("id", id);
  await db.from("label_access").delete().eq("label_id", id);
  if (want.length) await db.from("label_access").insert(want.map((member_id) => ({ label_id: id, member_id })));
  done();
  revalidatePath("/threads/[id]", "page");
}

export async function deleteLabel(formData: FormData) {
  await requireAdmin();
  const db = await supabaseServer();
  await db.from("labels").delete().eq("id", String(formData.get("id")));
  done();
}
