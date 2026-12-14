import { Resend } from "resend";

// Server-only. One client for the webhook, attachments and sending.
// The placeholder only lets builds without secrets (Vercel previews) load this module: Resend throws on a
// missing key at construction. With no real key, every call fails with Resend's invalid-key error instead.
export const resend = new Resend(process.env.RESEND_API_KEY || "re_missing_RESEND_API_KEY");
