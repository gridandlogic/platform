begin;

create table public.social_connection_attempts (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.clients(id) on delete cascade,
  platform public.social_platform not null,
  code_verifier text,
  return_origin text,
  phase text not null default 'waiting' check (phase in ('waiting','exchanging','ready','failed','saved')),
  candidates jsonb,
  error_message text,
  expires_at timestamptz not null default (now() + interval '15 minutes')
);

create index social_connection_attempts_expiry on public.social_connection_attempts (expires_at);

create table public.social_publish_requests (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id),
  account_id uuid not null references public.social_accounts(id),
  request_key uuid not null,
  stage text not null default 'started' check (stage in ('started','processing','posted','inbox','failed','unknown')),
  remote_id text,
  provider_reference text,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (actor_id, request_key)
);

create index social_publish_account_recent on public.social_publish_requests (account_id, created_at desc);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-video-upload', 'social-video-upload', false, 20971520, array['video/mp4'])
on conflict (id) do nothing;

create policy suite_upload_private_social_video on storage.objects for insert to authenticated
with check (
  bucket_id = 'social-video-upload'
  and cardinality(storage.foldername(name)) = 2
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and (select public.current_user_role()) in ('manager', 'super_admin')
  and case
    when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then suite_private.client_access(((storage.foldername(name))[1])::uuid, false)
    else false
  end
);

alter table public.social_connection_attempts enable row level security;
alter table public.social_publish_requests enable row level security;
revoke all on public.social_connection_attempts, public.social_publish_requests from public, anon, authenticated;
grant select, insert, update, delete on public.social_connection_attempts, public.social_publish_requests to service_role;

create function public.finish_social_connection(attempt uuid, actor uuid, selection text, existing_page uuid default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  request public.social_connection_attempts%rowtype;
  selected jsonb;
  linked uuid;
  previous uuid;
  remote_id text;
  expiry timestamptz;
begin
  select * into request from public.social_connection_attempts s
  where s.id = attempt and s.actor_id = actor and s.phase = 'ready' and s.expires_at > now() for update;
  if not found or not suite_private.manages_client(actor, request.company_id) then
    raise exception 'This connection is no longer available' using errcode = '42501';
  end if;
  select item into selected from jsonb_array_elements(request.candidates) item where item ->> 'id' = selection;
  if selected is null then raise exception 'Choose an account returned by the provider'; end if;
  remote_id := selected ->> 'id';
  expiry := (selected ->> 'expiresAt')::timestamptz;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(request.company_id::text, 985401));
  select id into previous from public.social_accounts
  where client_id = request.company_id and platform = request.platform and external_account_id = remote_id;

  if existing_page is not null then
    if previous is not null and previous <> existing_page then
      raise exception 'This account is already connected to another page in this company';
    end if;
    update public.social_accounts s
    set external_account_id = remote_id, profile_url = coalesce(selected ->> 'url', s.profile_url),
      connected_by = actor, connected_at = now(), disconnected_at = null, token_expires_at = expiry
    where s.id = existing_page and s.client_id = request.company_id and s.platform = request.platform
      and (s.external_account_id = remote_id or s.external_account_id like 'link:%')
    returning id into linked;
    if linked is null then raise exception 'Reconnect the same account or create a new page'; end if;
  else
    insert into public.social_accounts (
      client_id, platform, external_account_id, display_name, account_kind,
      profile_url, connected_by, token_expires_at
    ) values (
      request.company_id, request.platform, remote_id, left(selected ->> 'name', 120),
      selected ->> 'kind', selected ->> 'url', actor, expiry
    ) on conflict (client_id, platform, external_account_id) do update
      set connected_by = excluded.connected_by, connected_at = now(), disconnected_at = null,
        token_expires_at = excluded.token_expires_at, profile_url = excluded.profile_url
    returning id into linked;
  end if;

  insert into public.social_account_tokens (social_account_id, access_token, refresh_token, expires_at, scopes)
  values (linked, selected ->> 'accessToken', selected ->> 'refreshToken', expiry,
    array(select jsonb_array_elements_text(coalesce(selected -> 'scopes', '[]'::jsonb))))
  on conflict (social_account_id) do update set
    access_token = excluded.access_token, refresh_token = coalesce(excluded.refresh_token, social_account_tokens.refresh_token),
    expires_at = excluded.expires_at, scopes = excluded.scopes, updated_at = now();

  update public.social_connection_attempts set phase = 'saved', candidates = null, code_verifier = null where id = attempt;
  insert into public.audit_logs (actor_id, action, subject_id, client_id, details)
    values (actor, 'social.connection_saved', linked, request.company_id, jsonb_build_object('platform', request.platform));
  return linked;
end;
$$;

create function public.disconnect_company_social_account(actor uuid, account uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare company uuid;
begin
  select s.client_id into company from public.social_accounts s where s.id = account;
  if company is null or not suite_private.manages_client(actor, company) then
    raise exception 'Company management access is required' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(company::text, 985401));
  update public.social_accounts set disconnected_at = now(), token_expires_at = null where id = account;
  delete from public.social_account_tokens where social_account_id = account;
  insert into public.audit_logs (actor_id, action, subject_id, client_id)
    values (actor, 'social.connection_removed', account, company);
end;
$$;

revoke all on function public.finish_social_connection(uuid, uuid, text, uuid),
  public.disconnect_company_social_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.finish_social_connection(uuid, uuid, text, uuid),
  public.disconnect_company_social_account(uuid, uuid) to service_role;

commit;
