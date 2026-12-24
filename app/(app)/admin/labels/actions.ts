"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { COLORS } from "@/components/LabelChip";
import { validAlias } from "@/lib/alias";
import { DUPLICATE } from "@/lib/enums";
import { check, supabaseServer } from "@/lib/supabase/server";

// Admin-only through RLS (labels_admin_write, label_access_admin_write). A failed write throws (check).
// Ends on the plain page: an error from an earlier try is in the URL, and would stay on screen after a save that worked.
const done = () => {
  for (const p of ["/admin/labels", "/inbox", "/compose"]) revalidatePath(p);
  redirect("/admin/labels", RedirectType.replace);
};

export async function createLabel(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const color = COLORS.find((c) => c === formData.get("color")) ?? "gray";
  if (!name) return;
  const db = await supabaseServer();
  const res = await db.from("labels").insert({ name, color, restricted: formData.get("restricted") === "on" });
  if (res.error?.code === DUPLICATE) redirect(`/admin/labels?taken=${encodeURIComponent(name)}`); // names are unique
  check(res);
  done();
}

// A group: a label with an address (0015_group_addresses.sql). Its access list is its members. Created restricted and
// opened up last, so a failed step hides more, never less. The address can't be changed later: mail to the old one
// would have nowhere private to go.
export async function createGroup(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const alias = String(formData.get("alias") ?? "").trim().toLowerCase();
  const color = COLORS.find((c) => c === formData.get("color")) ?? "gray";
  const members = formData.getAll("memberId").map(String);
  if (!name) return;
  if (!validAlias(alias)) redirect(`/admin/labels?bad=${encodeURIComponent(alias)}`);
  const db = await supabaseServer();
  const res = await db.from("labels").insert({ name, alias, color, restricted: true }).select("id").single();
  if (res.error?.code === DUPLICATE) redirect(`/admin/labels?taken=${encodeURIComponent(name)}&a=${encodeURIComponent(alias)}`);
  const { data: group } = check(res);
  if (members.length) check(await db.from("label_access").insert(members.map((member_id) => ({ label_id: group!.id, member_id }))));
  if (formData.get("restricted") !== "on") check(await db.from("labels").update({ restricted: false }).eq("id", group!.id));
  done();
}

// Saves restricted + the access list together. Order fails closed: if a later step fails, fewer members
// can see the label's threads, never more.
export async function saveLabelAccess(formData: FormData) {
  await requireAdmin();
  const id = String(formData.get("id"));
  const want = formData.getAll("memberId").map(String);
  const db = await supabaseServer();
  check(await db.from("labels").update({ restricted: formData.get("restricted") === "on" }).eq("id", id));
  check(await db.from("label_access").delete().eq("label_id", id));
  if (want.length) check(await db.from("label_access").insert(want.map((member_id) => ({ label_id: id, member_id }))));
  revalidatePath("/threads/[id]", "page");
  done();
}

export async function deleteLabel(formData: FormData) {
  await requireAdmin();
  const db = await supabaseServer();
  check(await db.from("labels").delete().eq("id", String(formData.get("id"))));
  done();
}
