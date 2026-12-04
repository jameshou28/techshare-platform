import { Resend } from "resend";

// Server-only. One client for the webhook, attachments and sending.
export const resend = new Resend(process.env.RESEND_API_KEY);
