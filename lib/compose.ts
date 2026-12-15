// Pure helpers for building outbound mail. No I/O, so node --test runs them directly.
import { isMessageId } from "./threading.ts";

export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

// Browsers submit textarea line breaks as \r\n.
export const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

// The org's mailing address goes under the email when one is set (ORG_MAILING_ADDRESS, e.g. "The TechShare
// Project, PO Box 1, City, ST 00000"; optional by choice, 2026-12-13). No "reply STOP" line: these are personal
// emails and it read as automated (decided 2026-12-13). Replies saying STOP or unsubscribe still opt the contact
// out (lib/inbound.ts).
const footerLines = (mailingAddress?: string) => (mailingAddress?.trim() ? [mailingAddress.trim()] : []);

export function withFooter(body: string, mailingAddress?: string): string {
  const lines = footerLines(mailingAddress);
  return lines.length ? `${body.trimEnd()}\n\n--\n${lines.join("\n")}` : body.trimEnd();
}

const SITE = "https://techshareproject.org";
const INSTAGRAM = "https://instagram.com/techshareproject";
const YOUTUBE = "https://www.youtube.com/@TechShareProject";

// The sender's signature (logo | name, org, links) plus the footer, as the plain-text and HTML parts of one
// email. Images are PNGs served by the app (public/email/), because Gmail doesn't show SVG.
// The From header. A member's own address carries their name; the shared one the org's.
// Quoted because names can hold commas; quotes and backslashes are dropped rather than escaped.
export function fromHeader(addr: string, senderName: string | null, shared: boolean): string {
  if (shared || !senderName) return `The TechShare Project <${addr}>`;
  return `"${senderName.replace(/["\\\r\n]/g, "").trim()}, TechShare" <${addr}>`;
}

export function buildEmail(p: { body: string; senderName: string; mailingAddress?: string; assetBase: string }): { text: string; html: string } {
  const sigText = `${p.senderName}\nThe TechShare Project\ntechshareproject.org`;
  const text = withFooter(`${p.body.trimEnd()}\n\n${sigText}`, p.mailingAddress);
  const img = (file: string, size: number, alt: string) =>
    `<img src="${esc(p.assetBase)}/email/${file}" width="${size}" height="${size}" alt="${alt}" style="display:block;border:0;">`;
  const icon = (href: string, file: string, alt: string) =>
    `<td style="padding-right:8px;"><a href="${href}">${img(file, 24, alt)}</a></td>`;
  const signature = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:20px;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="padding-right:16px;border-right:2px solid #55793f;vertical-align:middle;">${img("logo.png", 80, "The TechShare Project")}</td>
<td style="padding-left:16px;vertical-align:middle;font-size:14px;line-height:20px;color:#20262e;">
<div style="font-size:16px;font-weight:bold;">${esc(p.senderName)}</div>
<div style="font-weight:bold;color:#55793f;">The TechShare Project</div>
<div><a href="${SITE}" style="color:#20262e;">techshareproject.org</a></div>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>${icon(INSTAGRAM, "instagram.png", "Instagram")}${icon(YOUTUBE, "youtube.png", "YouTube")}</tr></table>
</td></tr></table>`;
  const lines = footerLines(p.mailingAddress);
  const footer = lines.length ? `\n<p style="margin-top:24px;font-size:12px;line-height:18px;color:#6b7280;">${lines.map(esc).join("<br>")}</p>` : "";
  return { text, html: `${textToHtml(p.body)}\n${signature}${footer}` };
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain text from the compose box -> simple safe HTML (paragraphs + line breaks).
export function textToHtml(text: string): string {
  return normalizeNewlines(text)
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

// References = earlier Message-IDs in order, capped so the header stays a sane length.
export function threadingHeaders(messageIdsOldestFirst: string[], ownId: string): Record<string, string> {
  const ids = messageIdsOldestFirst.filter(isMessageId).slice(-20); // a malformed stored id would break the header
  const headers: Record<string, string> = { "Message-ID": ownId };
  if (ids.length) {
    headers["In-Reply-To"] = ids[ids.length - 1];
    headers["References"] = ids.join(" ");
  }
  return headers;
}

// One plain address. No commas, semicolons or quotes (they'd split into several recipients), and no
// trailing dot (a different spelling of the same address would slip past an opt-out lookup).
export function isEmail(s: string): boolean {
  return /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/.test(s);
}
