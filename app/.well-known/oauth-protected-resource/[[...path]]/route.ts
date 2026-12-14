import { cors, issuer, json } from "@/lib/oauth-server";

// RFC 9728: tells MCP clients which authorization server guards /api/mcp. Served at the bare path and with the
// resource path appended (/.well-known/oauth-protected-resource/api/mcp), since clients try both.
export function GET() {
  return json({ resource: `${issuer()}/api/mcp`, authorization_servers: [issuer()], bearer_methods_supported: ["header"], resource_name: "TechShare Outreach" });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
