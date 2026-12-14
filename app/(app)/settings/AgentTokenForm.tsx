"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { createAgentToken } from "./actions";

// The new token is shown here once and never again (only its hash is stored).
export function AgentTokenForm({ endpoint }: { endpoint: string }) {
  const [state, action] = useActionState(createAgentToken, {});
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
        <div role="status" className="flex flex-col gap-2 border border-sage-dark bg-sage-light/50 p-3">
          <p><strong>Copy this token now.</strong> It won&apos;t be shown again. Anyone with it can act as you, so keep it private.</p>
          <code className="block bg-white p-2 font-mono text-xs break-all select-all">{state.token}</code>
          <p className="font-semibold">Claude Code:</p>
          <code className="block bg-white p-2 font-mono text-xs break-all select-all">
            claude mcp add --transport http techshare {endpoint} --header &quot;Authorization: Bearer {state.token}&quot;
          </code>
          <p>Other agents: add an HTTP MCP server at <code className="font-mono">{endpoint}</code> with the header <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>.</p>
        </div>
      )}
    </div>
  );
}
