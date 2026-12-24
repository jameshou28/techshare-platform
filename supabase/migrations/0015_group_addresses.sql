-- Group addresses: eduquality@<mail domain>, shared by the members attached to it.
-- A group is a label with an address. label_access holds its members, and "restricted" hides its threads from
-- everyone else (0003_labels.sql), so there's no second permission system.

alter table labels add column alias text unique
  check (alias ~ '^[a-z0-9][a-z0-9._-]{0,30}$' and not alias_reserved(alias));

-- An address belongs to one member or one group. unique_violation, so the app reports it like any taken address.
-- ponytail: two admins claiming the same address in the same instant could both pass; one addresses table if that ever matters.
create function alias_not_taken() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'labels' and exists (select 1 from members where alias = new.alias))
    or (tg_table_name = 'members' and exists (select 1 from labels where alias = new.alias)) then
    raise unique_violation using message = format('the address %s is already taken', new.alias);
  end if;
  return null;
end $$;
-- After, and on any column: members_default_alias can set the alias when only the name was updated.
create trigger labels_alias_not_taken after insert or update on labels
  for each row when (new.alias is not null) execute function alias_not_taken();
create trigger members_alias_not_taken after insert or update on members
  for each row when (new.alias is not null) execute function alias_not_taken();

-- Same as 0013, but a name's address also skips the ones groups use.
create or replace function suggest_alias(p_name text, p_exclude uuid default null) returns text language plpgsql stable
set search_path = public as $$
declare
  base text := left(regexp_replace(lower(split_part(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), ' ', 1)), '[^a-z0-9]', '', 'g'), 28);
  candidate text;
  n int := 1;
begin
  if base = '' then return null; end if;
  candidate := case when alias_reserved(base) then base || '2' else base end;
  while exists (select 1 from members where alias = candidate and id is distinct from p_exclude)
    or exists (select 1 from labels where alias = candidate) loop
    n := n + 1;
    candidate := base || n;
  end loop;
  return candidate;
end $$;

-- A thread on a group's address gets the group's label in the same transaction, whether it started with inbound or
-- outbound mail, so a restricted group's thread is never visible to everyone, not even for a moment.
create function threads_group_label() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into thread_labels (thread_id, label_id)
    select new.id, id from labels where alias = split_part(new.mailbox, '@', 1);
  return null;
end $$;
create trigger threads_group_label after insert on threads
  for each row when (new.mailbox is not null) execute function threads_group_label();

-- The group address a waiting email was written from; null = the author's own.
alter table outbox add column from_alias text;
