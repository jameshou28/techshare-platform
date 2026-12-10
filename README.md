# TechShare Outreach Inbox

A shared inbox for TechShare's outreach address. Volunteers sign in with their own accounts (invite-only) and can see and assign threads, reply, and track contacts, without access to the org's main Gmail.

Next.js + Supabase + Resend on Vercel. Outgoing mail is safety-scanned with Gemini. Restricted labels control which members can see which threads, and admins can require approval before a member's emails go out.

- **Setup (dev, prod, local):** [docs/SETUP.md](docs/SETUP.md)
- **Checks:** `npm run lint && npm run typecheck && npm test && npm run build`
