-- Fixes to group addresses (0015) from code review.

-- Not valid in an email address without quotes: a dot at the end, or two in a row. Same rule in lib/alias.ts.
alter table labels add constraint labels_alias_dots check (alias !~ '\.\.|\.$');
alter table members add constraint members_alias_dots check (alias !~ '\.\.|\.$');

-- Same as 0015, and a group also can't take an address that old conversations use (a member's before a rename, or a
-- deleted group's). Those stay visible to everyone, so the group's mail could end up in one.
create or replace function alias_not_taken() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (tg_table_name = 'members' and exists (select 1 from labels where alias = new.alias))
    or (tg_table_name = 'labels' and exists (select 1 from members where alias = new.alias)) then
    raise unique_violation using message = format('the address %s is already taken', new.alias);
  end if;
  -- Only when the address is new: a group's own threads use it from then on.
  if tg_table_name = 'labels' and (tg_op = 'INSERT' or new.alias is distinct from old.alias)
    and exists (select 1 from threads where split_part(mailbox, '@', 1) = new.alias) then
    raise unique_violation using message = format('old conversations use the address %s', new.alias);
  end if;
  return null;
end $$;

-- While a group is open, any member can take its label off a thread. Restricting it puts the label back on every
-- thread of its address, so none stays visible to everyone.
create function group_restricted() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into thread_labels (thread_id, label_id)
    select id, new.id from threads where split_part(mailbox, '@', 1) = new.alias
    on conflict do nothing;
  return null;
end $$;
create trigger group_restricted after update on labels
  for each row when (new.alias is not null and new.restricted and not old.restricted) execute function group_restricted();
