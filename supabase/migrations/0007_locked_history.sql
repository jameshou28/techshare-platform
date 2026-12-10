-- Mail history members can't rewrite, found in the full review (2026-12-10).


-- Before this, any member could delete a contact or thread (and with it every message) or edit a sent
-- message through the API. The app does neither, so: deleting is admin-only, and messages are
-- insert-only, for mail you sent yourself or approved as an admin.
drop policy contacts_rw on contacts;
create policy contacts_read on contacts for select to authenticated using (is_member());
create policy contacts_add on contacts for insert to authenticated with check (is_member());
create policy contacts_edit on contacts for update to authenticated using (is_member()) with check (is_member());
create policy contacts_delete on contacts for delete to authenticated using (is_admin());
-- An opt-out can't be undone from the app: only the webhook (service role) sets opted_out.
revoke update on contacts from authenticated;
grant update (email, org_name, stage, owner_id, notes, updated_at) on contacts to authenticated;

drop policy threads_rw on threads;
create policy threads_read on threads for select to authenticated using (can_see_thread(id));
create policy threads_add on threads for insert to authenticated with check (can_see_thread(id));
create policy threads_edit on threads for update to authenticated using (can_see_thread(id)) with check (can_see_thread(id));
create policy threads_delete on threads for delete to authenticated using (is_admin());

drop policy messages_rw on messages;
create policy messages_read on messages for select to authenticated using (can_see_thread(thread_id));
create policy messages_add on messages for insert to authenticated with check (
  can_see_thread(thread_id) and direction = 'out' and (
    (sent_by = current_member_id() and approved_by is null)
    or (is_admin() and approved_by = current_member_id())
  )
);
