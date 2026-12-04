import { NextResponse, type NextRequest } from "next/server";
import { resend } from "@/lib/resend";
import { supabaseServer } from "@/lib/supabase/server";

// Files stay in Resend. Each click gets a fresh download URL (they expire after an hour).
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/attachments/[messageId]/[attId]">) {
  const { messageId, attId } = await ctx.params;
  const supabase = await supabaseServer();

  // RLS: a non-member gets no row, so this doubles as the auth check.
  const { data: msg } = await supabase
    .from("messages")
    .select("resend_email_id, attachments")
    .eq("id", messageId)
    .maybeSingle();
  const owns = (msg?.attachments as { id: string }[] | undefined)?.some((a) => a.id === attId);
  if (!msg?.resend_email_id || !owns) return new NextResponse("not found", { status: 404 });

  const { data, error } = await resend.emails.receiving.attachments.get({ emailId: msg.resend_email_id, id: attId });
  if (error || !data) return new NextResponse("attachment unavailable", { status: 502 });
  return NextResponse.redirect(data.download_url);
}
