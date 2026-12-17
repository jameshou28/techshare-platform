"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMember } from "@/lib/auth";
import { parseRecipients } from "@/lib/compose";
import { sendOutbound } from "@/lib/outbound";
import { supabaseServer } from "@/lib/supabase/server";
import type { FormState } from "@/components/SendForm";

const field = (fd: FormData, name: string) => String(fd.get(name) ?? "");
const badAddress = (bad: string) => ({ error: `“${bad}” isn't an email address. Separate addresses with commas.` });

export async function replyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireMember();
  const threadId = field(formData, "threadId");
  const extra = parseRecipients({ to: field(formData, "alsoTo"), cc: field(formData, "cc"), bcc: field(formData, "bcc") });
  if ("bad" in extra) return badAddress(extra.bad);
  const res = await sendOutbound(
    await supabaseServer(),
    me,
    { kind: "reply", threadId, body: field(formData, "body"), extra },
    { confirmToken: formData.get("confirm") === "on" ? field(formData, "confirmToken") : undefined },
  );
  if (!res.ok) return { error: res.error, scan: res.scan, needs: res.needs, confirmToken: res.confirmToken, existing: res.existing };
  revalidatePath(`/threads/${threadId}`);
  return res.queued ? { queued: true } : { sent: true };
}

export async function composeAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireMember();
  const r = parseRecipients({ to: field(formData, "to"), cc: field(formData, "cc"), bcc: field(formData, "bcc") });
  if ("bad" in r) return badAddress(r.bad);
  const [to, ...alsoTo] = r.to;
  if (!to) return { error: "Add at least one address under To." };
  const res = await sendOutbound(
    await supabaseServer(),
    me,
    {
      kind: "new",
      to,
      orgName: field(formData, "orgName").trim() || null,
      subject: field(formData, "subject"),
      body: field(formData, "body"),
      extra: { to: alsoTo, cc: r.cc, bcc: r.bcc },
    },
    {
      confirmToken: formData.get("confirm") === "on" ? field(formData, "confirmToken") : undefined,
      allowExisting: formData.get("allowExisting") === "on",
      from: formData.has("from") ? field(formData, "from") : undefined,
    },
  );
  if (!res.ok) return { error: res.error, scan: res.scan, needs: res.needs, confirmToken: res.confirmToken, existing: res.existing };
  redirect(res.queued ? "/outbox" : `/threads/${res.threadId}`);
}
