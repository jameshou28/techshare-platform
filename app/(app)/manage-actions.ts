"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { notifyAssigned } from "@/lib/notify";
import { supabaseServer } from "@/lib/supabase/server";

// Writes run as the signed-in member, so RLS still decides what's allowed.
// Inputs come from forms, so every enum is checked against an allow-list.

const THREAD_STATUSES = ["open", "waiting", "done"];
const STAGES = ["new", "contacted", "replied", "meeting", "partner", "declined"];

export async function setThreadStatus(formData: FormData) {
  await requireMember();
  const id = String(formData.get("threadId"));
  const status = String(formData.get("status"));
  if (!THREAD_STATUSES.includes(status)) return;
  const db = await supabaseServer();
  await db.from("threads").update({ status }).eq("id", id);
  revalidatePath(`/threads/${id}`);
}

// Replaces the thread's assignee set with the checked members.
export async function setAssignees(formData: FormData) {
  const me = await requireMember();
  const id = String(formData.get("threadId"));
  const want = new Set(formData.getAll("memberId").map(String));
  const db = await supabaseServer();

  const { data: current } = await db.from("thread_assignees").select("member_id").eq("thread_id", id);
  const have = new Set((current ?? []).map((r) => r.member_id as string));
  const add = [...want].filter((m) => !have.has(m));
  const remove = [...have].filter((m) => !want.has(m));

  const added = add.length > 0 && !(await db.from("thread_assignees").insert(add.map((member_id) => ({ thread_id: id, member_id })))).error;
  if (remove.length) await db.from("thread_assignees").delete().eq("thread_id", id).in("member_id", remove);
  revalidatePath(`/threads/${id}`);
  if (added) {
    try {
      await notifyAssigned(id, add, { id: me.id, name: me.name || me.email });
    } catch (e) {
      console.error(e); // they're assigned either way; the inbox shows it
    }
  }
}

export async function updateContact(formData: FormData) {
  await requireMember();
  const id = String(formData.get("contactId"));
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  const stage = formData.get("stage");
  if (stage !== null) {
    if (!STAGES.includes(String(stage))) return;
    patch.stage = String(stage);
  }
  const owner = formData.get("ownerId");
  if (owner !== null) patch.owner_id = String(owner) || null;
  const org = formData.get("orgName");
  if (org !== null) patch.org_name = String(org).trim() || null;
  const notes = formData.get("notes");
  if (notes !== null) patch.notes = String(notes).trim() || null;

  const db = await supabaseServer();
  await db.from("contacts").update(patch).eq("id", id);
  revalidatePath(`/contacts/${id}`);
  revalidatePath("/contacts");
  revalidatePath("/threads/[id]", "page"); // thread pages show the contact's stage
}

// RLS decides: members can only add/remove unrestricted labels, admins any.
export async function toggleThreadLabel(formData: FormData) {
  await requireMember();
  const thread_id = String(formData.get("threadId"));
  const label_id = String(formData.get("labelId"));
  const db = await supabaseServer();
  if (formData.get("on") === "true") await db.from("thread_labels").insert({ thread_id, label_id });
  else await db.from("thread_labels").delete().eq("thread_id", thread_id).eq("label_id", label_id);
  revalidatePath(`/threads/${thread_id}`);
}
