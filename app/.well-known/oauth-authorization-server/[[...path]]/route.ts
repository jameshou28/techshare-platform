import { cors, issuer, json } from "@/lib/oauth-server";

// RFC 8414 metadata for the authorization server.
export function GET() {
  const base = issuer();
  return json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: cors });
