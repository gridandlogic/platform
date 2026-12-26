begin;

alter table public.company_client_invites add column if not exists emailed_at timestamptz;

create table public.company_platform_requests (
  company_id uuid not null,
  email text not null,
  platform public.social_platform not null,
  requested_at timestamptz not null default now(),
  connected_at timestamptz,
  account_id uuid references public.social_accounts(id) on delete set null,
  primary key (company_id, email, platform),
  foreign key (company_id, email) references public.company_client_invites(client_id, email) on delete cascade
);

create function suite_private.owns_company_platform_request(who uuid, company uuid, address text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.company_client_invites i
    join public.profiles p on p.id = i.accepted_by
    join auth.users u on u.id = p.id
    where i.client_id = company and i.email = address and i.accepted_by = who
      and i.accepted_at is not null and p.role = 'client' and p.is_active
      and u.email_confirmed_at is not null and lower(u.email) = i.email
  );
$$;

create function suite_private.owns_current_company_platform_request(company uuid, address text)
returns boolean language sql stable security definer set search_path = ''
as $$ select suite_private.owns_company_platform_request(auth.uid(), company, address); $$;

alter table public.company_platform_requests enable row level security;
revoke all on public.company_platform_requests from public, anon, authenticated;
grant select on public.company_platform_requests to authenticated;

create policy read_company_platform_requests on public.company_platform_requests
for select to authenticated using (
  (select public.current_user_role()) in ('admin', 'super_admin')
  or suite_private.owns_current_company_platform_request(company_id, email)
);

create function public.social_connection_platforms(actor uuid, company uuid)
returns public.social_platform[] language sql stable security definer set search_path = ''
as $$
  select case when suite_private.manages_client(actor, company)
    then enum_range(null::public.social_platform)
    else array(
      select p.platform from public.company_platform_requests p
      where p.company_id = company and p.connected_at is null
        and suite_private.owns_company_platform_request(actor, p.company_id, p.email)
    ) end;
$$;

create function public.reserve_company_access_request(actor uuid, company uuid, address text, networks public.social_platform[])
returns table (company_name text, reservation timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare existing public.company_client_invites%rowtype;
declare name text;
declare sent_at timestamptz := now();
begin
  if not suite_private.manages_client(actor, company) then
    raise exception 'Company invitations require an admin' using errcode = '42501';
  end if;
  address := lower(btrim(address));
  if address is null or length(address) > 254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid client email address';
  end if;
  if networks is null or cardinality(networks) > 6 or array_position(networks, null) is not null then
    raise exception 'Choose up to six supported platforms';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 518391));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(company::text || ':' || address, 683214));
  if (select count(*) from public.company_client_invites i where i.invited_by = actor
        and i.invited_at > now() - interval '1 hour') >= 25 then
    raise exception 'Invitation limit reached. Try again in an hour.';
  end if;

  select * into existing from public.company_client_invites i where i.client_id = company and i.email = address for update;
  if existing.invited_at > now() - interval '60 seconds' then
    raise exception 'This client was invited recently. Try again in a minute.';
  end if;
  if existing.accepted_at is null then
    name := public.reserve_company_client_invite(actor, company, address);
  else
    if cardinality(networks) = 0 then raise exception 'This client already has workspace access'; end if;
    update public.company_client_invites i set invited_by = actor, invited_at = sent_at, emailed_at = null
      where i.client_id = company and i.email = address;
    select c.name into name from public.clients c where c.id = company;
  end if;

  update public.company_client_invites i set emailed_at = null where i.client_id = company and i.email = address;

  insert into public.company_platform_requests (company_id, email, platform)
    select company, address, platform from (select distinct unnest(networks) as platform) selected
    on conflict (company_id, email, platform) do update set
      requested_at = now(), connected_at = null, account_id = null
      where company_platform_requests.connected_at is null or not exists (
        select 1 from public.social_accounts a
        where a.id = company_platform_requests.account_id and a.disconnected_at is null
      );
  return query select name, sent_at;
end;
$$;

create function public.mark_company_access_email_sent(company uuid, address text, reservation timestamptz)
returns void language sql security definer set search_path = ''
as $$
  update public.company_client_invites i set emailed_at = now()
  where i.client_id = company and i.email = address and i.invited_at = reservation;
$$;

create or replace function public.finish_social_connection(attempt uuid, actor uuid, selection text, existing_page uuid default null)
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
  if not found or not coalesce(request.platform = any(public.social_connection_platforms(actor, request.company_id)), false) then
    raise exception 'This connection is no longer available' using errcode = '42501';
  end if;
  if not suite_private.manages_client(actor, request.company_id) then
    perform 1 from public.company_platform_requests p
    where p.company_id = request.company_id and p.platform = request.platform and p.connected_at is null
      and suite_private.owns_company_platform_request(actor, p.company_id, p.email)
    for update;
    if not found then raise exception 'This platform request has already been completed' using errcode = '42501'; end if;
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

  update public.company_platform_requests p set connected_at = now(), account_id = linked
  where p.company_id = request.company_id and p.platform = request.platform and p.connected_at is null
    and suite_private.owns_company_platform_request(actor, p.company_id, p.email);

  update public.social_connection_attempts set phase = 'saved', candidates = null, code_verifier = null where id = attempt;
  insert into public.audit_logs (actor_id, action, subject_id, client_id, details)
    values (actor, 'social.connection_saved', linked, request.company_id, jsonb_build_object('platform', request.platform));
  return linked;
end;
$$;

revoke all on function suite_private.owns_company_platform_request(uuid, uuid, text) from public, anon, authenticated;
revoke all on function suite_private.owns_current_company_platform_request(uuid, text) from public, anon, authenticated;
grant execute on function suite_private.owns_current_company_platform_request(uuid, text) to authenticated;
revoke all on function public.social_connection_platforms(uuid, uuid),
  public.reserve_company_access_request(uuid, uuid, text, public.social_platform[]),
  public.mark_company_access_email_sent(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.social_connection_platforms(uuid, uuid),
  public.reserve_company_access_request(uuid, uuid, text, public.social_platform[]),
  public.mark_company_access_email_sent(uuid, text, timestamptz) to service_role;

commit;
