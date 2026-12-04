// Pure helpers for building outbound mail. No I/O, so node --test runs them directly.

export function replySubject(subject: string): string {
  const s = subject.trim();
  return /^re\s*:/i.test(s) ? s : `Re: ${s}`;
}

// Every outbound email carries the org's mailing address and an opt-out line (CAN-SPAM).
export function footer(mailingAddress: string): string {
  return `--\nTechShare Project\n${mailingAddress}\nReply STOP to stop receiving emails from us.`;
}

export function withFooter(body: string, mailingAddress: string): string {
  return `${body.trimEnd()}\n\n${footer(mailingAddress)}`;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain text from the compose box -> simple safe HTML (paragraphs + line breaks).
export function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

// References = earlier Message-IDs in order, capped so the header stays a sane length.
export function threadingHeaders(messageIdsOldestFirst: string[], ownId: string): Record<string, string> {
  const ids = messageIdsOldestFirst.filter(Boolean).slice(-20);
  const headers: Record<string, string> = { "Message-ID": ownId };
  if (ids.length) {
    headers["In-Reply-To"] = ids[ids.length - 1];
    headers["References"] = ids.join(" ");
  }
  return headers;
}

export function isEmail(s: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
}
