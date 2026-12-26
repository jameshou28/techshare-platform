// Member addresses (alias@<mail domain>). Safe to import from client components.

// Never a member's address (mirrors alias_reserved in 0013_member_aliases.sql). notify@ above all:
// replies to notifications must not come back in as new threads.
export const RESERVED = ["outreach", "notify", "no-reply", "noreply", "postmaster", "abuse", "admin", "info", "support", "hello"];

// No dot at the end or two in a row: not valid in an email address (0016_group_address_fixes.sql has the same rule).
export const validAlias = (a: string) => /^[a-z0-9][a-z0-9._-]{0,30}$/.test(a) && !/\.\.|\.$/.test(a) && !RESERVED.includes(a);

// The address a name gets, as suggest_alias() in 0013 makes it before numbering a clash (which only the DB knows).
export function aliasFromName(name: string): string | null {
  const base = name.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 28);
  if (!base) return null;
  return RESERVED.includes(base) ? `${base}2` : base;
}

// MAIL_DOMAIN as a bare host. Tolerates "https://mail.x.org/" (prod had that once, which broke Message-IDs and From
// addresses). "" when unset: preview builds prerender pages without it.
export const cleanDomain = (raw: string | undefined) => (raw ?? "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "");
export const mailDomain = () => cleanDomain(process.env.MAIL_DOMAIN);

// The domain above a "mail." one: techshareproject.org for mail.techshareproject.org. Only admins get mail there
// (lib/inbound.ts). Null when the mail domain has no "mail." in front.
export const rootDomain = (domain: string) => (domain.startsWith("mail.") ? domain.slice(5) : null);

// An address that only leads back to this app.
export const isOurs = (addr: string, domain = mailDomain()) =>
  [domain, rootDomain(domain)].some((d) => !!d && addr.endsWith(`@${d}`));
