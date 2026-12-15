-- Per-member addresses: james@<mail domain>. Mirrors RESERVED in lib/inbound.ts.

create function alias_reserved(a text) returns boolean language sql immutable as $$
  select a = any (array['outreach','notify','no-reply','noreply','postmaster','abuse','admin','info','support','hello'])
$$;

alter table members add column alias text unique
  check (alias ~ '^[a-z0-9][a-z0-9._-]{0,30}$' and not alias_reserved(alias));

-- The address a thread was started from; replies keep using it. Null = the shared outreach address.
alter table threads add column mailbox text;

-- The free address a name would get: its first word (james), numbered on a clash (james2, …). Null if the
-- first word has no a-z/0-9. lib/alias.ts aliasFromName mirrors the un-numbered part for previews.
create function suggest_alias(p_name text, p_exclude uuid default null) returns text language plpgsql stable
set search_path = public as $$
declare
  base text := left(regexp_replace(lower(split_part(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ' ', 1)), '[^a-z0-9]', '', 'g'), 28);
  candidate text;
  n int := 1;
begin
  if base = '' then return null; end if;
  candidate := case when alias_reserved(base) then base || '2' else base end;
  while exists (select 1 from members where alias = candidate and id is distinct from p_exclude) loop
    n := n + 1;
    candidate := base || n;
  end loop;
  return candidate;
end $$;

-- Fills in an address the first time a member has a name.
create function members_default_alias() returns trigger language plpgsql set search_path = public as $$
begin
  new.alias := suggest_alias(new.name, new.id);
  return new;
end $$;

create trigger members_default_alias before insert or update of name on members
  for each row when (new.alias is null and new.name is not null)
  execute function members_default_alias();

update members set name = name where alias is null and name is not null;
