begin;

drop policy if exists staff_read_client_rows on public.clients;
create policy staff_read_client_rows on public.clients
for select to authenticated
using ((select public.current_user_role()) in ('admin', 'super_admin'));

drop policy if exists create_clients on public.clients;
create policy create_clients on public.clients
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and (select public.current_user_role()) in ('admin', 'super_admin')
);

commit;
