-- OAuth for the MCP endpoint, so claude.ai (and other apps that only connect through OAuth) can add TechShare
-- Outreach as a connector. A member clicks Allow; the app gets an ordinary agent token (api_tokens), revocable
-- under Settings, with the same rules as a hand-made one. Server-only tables: RLS on, no policies.

-- Apps registered through dynamic client registration (RFC 7591). Apps that identify themselves with a client
-- metadata document URL (CIMD) aren't stored; their document is fetched when they ask.
create table oauth_clients (
  client_id text primary key,
  client_name text not null,
  redirect_uris text[] not null,
  created_at timestamptz not null default now()
);

-- One-time codes from the Allow page, swapped for a token within 10 minutes (PKCE S256 required).
create table oauth_codes (
  code_hash text primary key,
  client_id text not null,
  client_name text not null,
  member_id uuid not null references members (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

alter table oauth_clients enable row level security;
alter table oauth_codes enable row level security;
