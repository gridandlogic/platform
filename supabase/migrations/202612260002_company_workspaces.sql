begin;

alter table public.social_accounts add column if not exists profile_url text;

create index if not exists clients_name_id_idx on public.clients (name, id);

create or replace function suite_private.manages_client(who uuid, target uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p join public.clients c on c.id = target
    where p.id = who and p.is_active and p.role in ('admin', 'super_admin')
  );
$$;

create or replace function suite_private.client_access(target uuid, full_access boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select suite_private.manages_client(auth.uid(), target)
    or coalesce(not full_access and public.current_user_role() = 'manager' and exists (
      select 1 from public.manager_assignments a
      where a.user_id = auth.uid() and a.client_id = target and a.social_account_id is not null
    ), false);
$$;

create or replace function suite_private.account_access(who uuid, target_client uuid, target_account uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.social_accounts s join public.profiles p on p.id = who
    where s.id = target_account and s.client_id = target_client and p.is_active
      and (suite_private.manages_client(who, target_client) or (
        p.role = 'manager' and exists (
          select 1 from public.manager_assignments a
          where a.user_id = who and a.client_id = target_client and a.social_account_id = target_account
        )
      ))
  );
$$;

drop policy if exists create_clients on public.clients;
create policy create_clients on public.clients for insert to authenticated
with check (created_by = (select auth.uid()) and (select public.current_user_role()) = 'super_admin');

drop policy if exists update_clients on public.clients;
create policy update_clients on public.clients for update to authenticated
using ((select public.current_user_role()) = 'super_admin')
with check ((select public.current_user_role()) = 'super_admin');

drop policy if exists manage_hashtags on public.hashtag_groups;
create policy manage_hashtags on public.hashtag_groups for all to authenticated
using ((select public.current_user_role()) = 'super_admin')
with check ((select public.current_user_role()) = 'super_admin');

drop policy if exists manage_memories on public.client_memories;
create policy manage_memories on public.client_memories for all to authenticated
using ((select public.current_user_role()) = 'super_admin')
with check ((select public.current_user_role()) = 'super_admin');

drop policy if exists suite_upload_post_media on storage.objects;
create policy suite_upload_post_media on storage.objects for insert to authenticated
with check (
  bucket_id = 'post-media' and cardinality(storage.foldername(name)) = 2
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and (select public.current_user_role()) in ('manager', 'super_admin')
  and case
    when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then suite_private.client_access(((storage.foldername(name))[1])::uuid, false)
    else false
  end
);

-- Scope the existing post write RPCs at the API boundary.
alter function public.create_post_batch(jsonb) set schema suite_private;
alter function public.queue_draft(uuid, timestamptz) set schema suite_private;
alter function public.delete_unpublished_post(uuid) set schema suite_private;
revoke all on function suite_private.create_post_batch(jsonb),
  suite_private.queue_draft(uuid, timestamptz), suite_private.delete_unpublished_post(uuid)
from public, anon, authenticated;

create function public.create_post_batch(items jsonb)
returns uuid[] language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.current_user_role() in ('manager', 'super_admin'), false) then
    raise exception 'Post creation is restricted' using errcode = '42501';
  end if;
  return suite_private.create_post_batch(items);
end;
$$;

create function public.queue_draft(target uuid, publish_at timestamptz)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.current_user_role() in ('manager', 'super_admin'), false) then
    raise exception 'Scheduling is restricted' using errcode = '42501';
  end if;
  perform suite_private.queue_draft(target, publish_at);
end;
$$;

create function public.delete_unpublished_post(target uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.current_user_role() in ('manager', 'super_admin'), false) then
    raise exception 'Deleting posts is restricted' using errcode = '42501';
  end if;
  perform suite_private.delete_unpublished_post(target);
end;
$$;

create function public.register_company_page(
  target_company uuid, network public.social_platform, page_name text, url text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  host_pattern text;
  page_id uuid;
begin
  if public.current_user_role() is distinct from 'super_admin' then
    raise exception 'Only super admins can add pages' using errcode = '42501';
  end if;
  host_pattern := case network
    when 'facebook' then '(www\.|m\.)?facebook\.com'
    when 'instagram' then '(www\.)?instagram\.com'
    when 'threads' then '(www\.)?threads\.(com|net)'
    when 'linkedin' then '(www\.)?linkedin\.com'
  end;
  if host_pattern is null or url is null or length(url) > 1000
     or url !~ ('^https://' || host_pattern || '/[^[:space:]/?#][^[:space:]#]*$')
     or char_length(btrim(coalesce(page_name, ''))) not between 1 and 120 then
    raise exception 'Enter a page name and an HTTPS link for the selected platform';
  end if;
  if network = 'threads' then
    url := regexp_replace(url, '^https://(www\.)?threads\.net/', 'https://threads.com/');
  end if;
  url := regexp_replace(regexp_replace(url, '^https://(www\.|m\.)', 'https://'), '/$', '');
  insert into public.social_accounts (
    client_id, platform, external_account_id, display_name, account_kind,
    profile_url, connected_by, disconnected_at
  ) values (
    target_company, network, 'link:' || url, btrim(page_name),
    case network when 'instagram' then 'professional' when 'threads' then 'profile'
      when 'linkedin' then 'organization' else 'page' end,
    url, auth.uid(), now()
  ) on conflict (client_id, platform, external_account_id) do nothing returning id into page_id;
  if page_id is null then raise exception 'This page is already listed in this company'; end if;
  return page_id;
end;
$$;

create function suite_private.enforce_manager_assignment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare member_role public.suite_role;
declare member_active boolean;
begin
  select p.role, p.is_active into member_role, member_active
  from public.profiles p where p.id = new.user_id for update;

  if member_role is distinct from 'manager' or not coalesce(member_active, false)
     or new.social_account_id is null then
    raise exception 'Choose an active manager and an individual page' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.manager_assignments a
    where a.user_id = new.user_id and a.client_id = new.client_id and a.social_account_id = new.social_account_id
  ) then return new; end if;
  if (select count(*) from public.manager_assignments a where a.user_id = new.user_id
      and a.client_id = new.client_id and a.social_account_id is not null) >= 10 then
    raise exception 'A manager can have at most 10 pages in a company';
  end if;
  if not exists (
    select 1 from public.manager_assignments a where a.user_id = new.user_id
      and a.client_id = new.client_id and a.social_account_id is not null
  ) and (select count(distinct a.client_id) from public.manager_assignments a
    where a.user_id = new.user_id and a.social_account_id is not null) >= 10 then
    raise exception 'A manager can work on at most 10 companies';
  end if;
  return new;
end;
$$;

create trigger enforce_manager_assignment
before insert or update of user_id, client_id, social_account_id on public.manager_assignments
for each row execute function suite_private.enforce_manager_assignment();

create or replace function public.set_client_assignment(
  target_user uuid, target_client uuid, target_account uuid, assigned boolean
)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor_role public.suite_role := public.current_user_role();
begin
  if not coalesce(actor_role in ('admin', 'super_admin'), false)
     or assigned is null or target_account is null
     or (not assigned and actor_role is distinct from 'super_admin') then
    raise exception 'This page assignment change is restricted' using errcode = '42501';
  end if;
  perform 1 from public.profiles p where p.id = target_user and p.role = 'manager' for update;
  if not found then raise exception 'Choose a manager' using errcode = '42501'; end if;
  if assigned then
    insert into public.manager_assignments (user_id, client_id, social_account_id, assigned_by)
    values (target_user, target_client, target_account, auth.uid()) on conflict do nothing;
  else
    delete from public.manager_assignments a where a.user_id = target_user
      and a.client_id = target_client and a.social_account_id = target_account;
  end if;
end;
$$;

create function public.save_company_manager_pages(target_user uuid, target_company uuid, pages uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
declare actor_role public.suite_role := public.current_user_role();
begin
  if not coalesce(actor_role in ('admin', 'super_admin'), false) then
    raise exception 'Only admins can assign managers' using errcode = '42501';
  end if;
  if pages is null or cardinality(pages) > 10 or array_position(pages, null) is not null then
    raise exception 'Choose up to 10 pages';
  end if;
  perform 1 from public.profiles p where p.id = target_user and p.role = 'manager' and p.is_active for update;
  if not found then raise exception 'Choose an approved manager' using errcode = '42501'; end if;
  if not exists (select 1 from public.clients c where c.id = target_company)
     or exists (select 1 from unnest(pages) as input(id) where not exists (
       select 1 from public.social_accounts s where s.client_id = target_company and s.id = input.id
     )) then
    raise exception 'Choose pages from this company';
  end if;
  if actor_role = 'super_admin' then
    delete from public.manager_assignments a where a.user_id = target_user and a.client_id = target_company
      and a.social_account_id is not null and not(a.social_account_id = any(pages));
  end if;
  insert into public.manager_assignments (user_id, client_id, social_account_id, assigned_by)
  select distinct target_user, target_company, input.id, auth.uid() from unnest(pages) as input(id)
  on conflict do nothing;
end;
$$;

create function public.edit_unpublished_company_post(
  target_post uuid, base text, scheduled timestamptz, captions jsonb
)
returns void language plpgsql security definer set search_path = ''
as $$
declare p public.posts%rowtype;
begin
  if public.current_user_role() is distinct from 'super_admin' then
    raise exception 'Only super admins can edit other users'' posts' using errcode = '42501';
  end if;
  select * into p from public.posts where id = target_post for update;
  if p.id is null or p.status not in ('draft', 'queued') or exists (
    select 1 from public.post_variants v where v.post_id = target_post and v.attempt_count > 0
  ) then
    raise exception 'Only an unattempted draft or queued post can be changed';
  end if;
  if base is null or char_length(base) > 10000 or jsonb_typeof(captions) is distinct from 'object'
     or (p.status = 'queued' and scheduled is null) then
    raise exception 'Check the caption and scheduled time';
  end if;
  if exists (
    select 1 from jsonb_each(captions) as c(id, caption)
    where jsonb_typeof(c.caption) <> 'string' or char_length(c.caption #>> '{}') > 10000
       or not exists (select 1 from public.post_variants v where v.post_id = target_post and v.id::text = c.id)
  ) then
    raise exception 'One or more platform captions are invalid';
  end if;
  update public.post_variants v set caption = captions ->> (v.id::text)
  where v.post_id = target_post and captions ? (v.id::text);
  update public.posts set base_caption = base, scheduled_at = scheduled where id = target_post;
  insert into public.audit_logs (actor_id, action, subject_id, client_id)
  values (auth.uid(), 'post.edited', target_post, p.client_id);
end;
$$;

revoke all on function suite_private.enforce_manager_assignment() from public, anon, authenticated;
revoke all on function public.create_post_batch(jsonb), public.queue_draft(uuid, timestamptz),
  public.delete_unpublished_post(uuid), public.register_company_page(uuid, public.social_platform, text, text),
  public.save_company_manager_pages(uuid, uuid, uuid[]),
  public.edit_unpublished_company_post(uuid, text, timestamptz, jsonb)
from public, anon, authenticated;
grant execute on function public.create_post_batch(jsonb), public.queue_draft(uuid, timestamptz),
  public.delete_unpublished_post(uuid), public.register_company_page(uuid, public.social_platform, text, text),
  public.save_company_manager_pages(uuid, uuid, uuid[]),
  public.edit_unpublished_company_post(uuid, text, timestamptz, jsonb)
to authenticated;

commit;
