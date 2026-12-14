"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { createAgentToken } from "./actions";

// What the volunteer pastes into their agent: how to connect, then how to behave in a shared inbox.
function setupPrompt(endpoint: string, token: string) {
  return `Set up the TechShare Outreach inbox for me. It's the shared email inbox my nonprofit (The TechShare Project) uses for outreach to schools, libraries and partners.

1. Connect to its MCP server.
   - If you're Claude Code, run:
     claude mcp add --transport http techshare ${endpoint} --header "Authorization: Bearer ${token}"
     then tell me if I need to restart this session for the tools to load.
   - Otherwise, add an HTTP (Streamable HTTP) MCP server named "techshare" at ${endpoint} with the header:
     Authorization: Bearer ${token}
2. Call the whoami tool and tell me who you're acting as and whether my emails need an admin's approval.

How to work in the inbox:
- You act as me, and teammates see everything you do under my name. Be accurate and professional.
- Only write emails I've asked for. Your first email waits for a person to approve it; after that, emails the safety scan passes are sent right away, so get them right the first time. Flagged ones wait for review.
- Before emailing someone new, check list_contacts and list_threads for that person and their organization. If the team has already been in touch, reply in that thread (send_reply) instead of starting a new conversation. send_email refuses an address we've already emailed; only pass allow_existing_contact if I explicitly ask for a separate conversation.
- Don't add a signature or sign-off with contact details; my signature is added automatically.
- Read a thread with read_thread before replying to it, and don't email contacts who opted out.
- Ask before assigning threads to other people or changing a contact's stage or owner.
- That token is a password for my account: don't repeat it back, log it, or put it anywhere else.`;
}

// The new token is shown here once and never again (only its hash is stored).
export function AgentTokenForm({ endpoint }: { endpoint: string }) {
  const [state, action] = useActionState(createAgentToken, {});
  const [copied, setCopied] = useState(false);
  const copy = async (token: string) => {
    await navigator.clipboard.writeText(setupPrompt(endpoint, token));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 font-semibold">
          New token
          <input name="name" required maxLength={60} className="field w-72" placeholder="Claude on my laptop" />
        </label>
        <SubmitButton pendingText="Creating…" className="btn btn-primary">Create token</SubmitButton>
      </form>
      {state.error && <p role="alert" className="border border-red-800 bg-red-50 p-3 text-red-900">{state.error}</p>}
      {state.token && (
        <div role="status" className="flex flex-col gap-3 border border-sage-dark bg-sage-light/50 p-3">
          <p><strong>Copy this now.</strong> The token won&apos;t be shown again. Anyone with it can act as you, so keep it private.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => copy(state.token!)} className="btn btn-primary">
              {copied ? "Copied!" : "Copy setup prompt"}
            </button>
            <span className="text-muted">Paste it into your agent (Claude Code, Claude Desktop, Cursor…). It connects itself and learns the house rules.</span>
          </div>
          <details>
            <summary className="cursor-pointer font-semibold">Or set it up by hand</summary>
            <div className="mt-2 flex flex-col gap-2">
              <p>Token:</p>
              <code className="block bg-white p-2 font-mono text-xs break-all select-all">{state.token}</code>
              <p>Claude Code:</p>
              <code className="block bg-white p-2 font-mono text-xs break-all select-all">
                claude mcp add --transport http techshare {endpoint} --header &quot;Authorization: Bearer {state.token}&quot;
              </code>
              <p>Other agents: an HTTP MCP server at <code className="font-mono">{endpoint}</code> with the header <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>.</p>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
