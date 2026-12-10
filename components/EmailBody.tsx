// Displays untrusted email HTML. Two layers keep it inert:
// - sandbox with no allow-scripts / allow-same-origin / allow-forms: no JS, no access to our cookies or page, no form posts
// - a CSP inside the document: no scripts, frames, fetches or fonts; only images and inline styles
// The email's own <meta> tags are also dropped (stripMeta): a <meta http-equiv="refresh"> blanks the email in
// Chromium, and could navigate the frame elsewhere in browsers that allow it.
// ponytail: no DOMPurify. The sandbox + CSP are native and cover script execution; add a sanitizer if we ever render email HTML outside an iframe.
import { stripMeta } from "@/lib/threading";

const CSP = "default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline'";

export function EmailBody({ html, text }: { html: string | null; text: string | null }) {
  if (!html) {
    return <pre className="font-sans text-sm break-words whitespace-pre-wrap">{text ?? ""}</pre>;
  }
  const doc = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<base target="_blank">
<style>body{font-family:system-ui,sans-serif;font-size:14px;margin:0;word-break:break-word}img{max-width:100%;height:auto}</style>
</head><body>${stripMeta(html)}</body></html>`;

  return (
    <iframe
      title="Email content"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      referrerPolicy="no-referrer"
      className="h-96 w-full resize-y overflow-auto border border-ink/15 bg-white"
    />
  );
}
