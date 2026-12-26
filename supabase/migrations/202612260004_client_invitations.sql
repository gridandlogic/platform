begin;

create table public.company_client_invites (
  client_id uuid not null references public.clients(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) <= 254),
  invited_by uuid references public.profiles(id) on delete set null,
  invited_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  primary key (client_id, email)
);
create index company_client_invites_email_idx on public.company_client_invites (email);
create index company_client_invites_member_idx on public.company_client_invites (accepted_by, client_id);
alter table public.company_client_invites enable row level security;
revoke all on public.company_client_invites from public, anon, authenticated;
grant select on public.company_client_invites to authenticated;
create policy staff_read_company_invites on public.company_client_invites for select to authenticated
using ((select public.current_user_role()) in ('admin', 'super_admin'));

drop policy create_clients on public.clients;
create policy create_clients on public.clients for insert to authenticated
with check (created_by = (select auth.uid()) and (select public.current_user_role()) in ('admin', 'super_admin'));

-- Serialize company creation so concurrent requests respect the 1,000-company capacity.
create table suite_private.company_capacity (
  singleton boolean primary key default true check (singleton),
  company_count bigint not null check (company_count >= 0)
);
lock table public.clients in share row exclusive mode;
insert into suite_private.company_capacity (company_count) select count(*) from public.clients;
revoke all on suite_private.company_capacity from public, anon, authenticated;

create function suite_private.track_company_capacity()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update suite_private.company_capacity set company_count = company_count + 1
    where singleton and company_count < 1000;
    if not found then raise exception 'The workspace already has 1,000 companies'; end if;
  else
    update suite_private.company_capacity set company_count = company_count - 1 where singleton;
  end if;
  return null;
end;
$$;
revoke all on function suite_private.track_company_capacity() from public, anon, authenticated;
create trigger track_company_capacity after insert or delete on public.clients
for each row execute function suite_private.track_company_capacity();

create or replace function public.team_directory()
returns table (id uuid, full_name text, email text, role public.suite_role, is_active boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare actor_role public.suite_role := public.current_user_role();
begin
  if not coalesce(actor_role in ('super_admin', 'admin'), false) then
    raise exception 'Team access is restricted' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, u.email::text,
      case when p.role = 'manager' and not p.is_active and exists (
        select 1 from public.company_client_invites i where i.email = lower(u.email)
          and (i.accepted_at is not null or i.expires_at > now())
      ) then 'client'::public.suite_role else p.role end,
      p.is_active
    from public.profiles p join auth.users u on u.id = p.id
    where actor_role = 'super_admin' or (p.role = 'manager' and p.is_active)
    order by p.full_name, u.email, p.id;
end;
$$;

create function suite_private.client_membership(who uuid, company uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.company_client_invites i
    join auth.users u on u.id = i.accepted_by
    where i.client_id = company and i.accepted_by = who and i.accepted_at is not null
      and u.email_confirmed_at is not null and lower(u.email) = i.email
  );
$$;

create or replace function suite_private.client_access(target uuid, full_access boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select suite_private.manages_client(auth.uid(), target)
    or coalesce(not full_access and (
      (public.current_user_role() = 'manager' and exists (
        select 1 from public.manager_assignments a where a.user_id = auth.uid()
          and a.client_id = target and a.social_account_id is not null
      ))
      or (public.current_user_role() = 'client' and suite_private.client_membership(auth.uid(), target))
    ), false);
$$;

create or replace function suite_private.account_access(who uuid, target_client uuid, target_account uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.social_accounts s join public.profiles p on p.id = who
    where s.id = target_account and s.client_id = target_client and p.is_active
      and (suite_private.manages_client(who, target_client)
        or (p.role = 'client' and suite_private.client_membership(who, target_client))
        or (p.role = 'manager' and exists (
          select 1 from public.manager_assignments a where a.user_id = who
            and a.client_id = target_client and a.social_account_id = target_account
        )))
  );
$$;

-- Staff can see hashtags through existing rules. Clients only need pages and posts.
drop policy read_hashtags on public.hashtag_groups;
create policy read_hashtags on public.hashtag_groups for select to authenticated using (
  suite_private.client_access(client_id, true) or (
    (select public.current_user_role()) = 'manager' and exists (
      select 1 from public.social_accounts s where s.client_id = hashtag_groups.client_id
        and s.platform = hashtag_groups.platform
    )
  )
);

create or replace function public.set_team_member(target uuid, new_role public.suite_role, active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'super_admin' or target = auth.uid() then
    raise exception 'Only a super admin can change another team member' using errcode = '42501';
  end if;
  if not coalesce(new_role in ('admin', 'manager'), false) or active is null then
    raise exception 'Choose admin or manager and a valid activation status';
  end if;
  update public.profiles p set role = new_role, is_active = active
  where p.id = target and p.role in ('admin', 'manager')
    and not exists (
      select 1 from public.company_client_invites i join auth.users u on lower(u.email) = i.email
      where u.id = p.id and (i.accepted_at is not null or i.expires_at > now())
    );
  if not found then raise exception 'Team member not found or protected'; end if;
end;
$$;

create function public.claim_company_client_access()
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  address text;
  member public.profiles%rowtype;
  claimed integer;
begin
  if actor is null then return false; end if;
  select * into member from public.profiles where id = actor for update;
  if not found or not ((member.role = 'manager' and not member.is_active) or
                        (member.role = 'client' and member.is_active)) then return false; end if;

  select lower(u.email) into address from auth.users u where u.id = actor and u.email_confirmed_at is not null;
  if address is null then return false; end if;
  update public.company_client_invites set accepted_by = actor, accepted_at = now()
  where email = address and expires_at > now() and accepted_at is null;
  get diagnostics claimed = row_count;
  if claimed = 0 then return false; end if;

  if member.role = 'manager' then
    update public.profiles set role = 'client', is_active = true where id = actor;
  end if;
  return true;
end;
$$;

-- Called only by the invitation Edge Function after validating the caller's JWT.
create function public.reserve_company_client_invite(actor uuid, company uuid, address text)
returns text language plpgsql security definer set search_path = ''
as $$
declare company_name text;
declare invited uuid;
begin
  if not suite_private.manages_client(actor, company) then
    raise exception 'Company invitations require an admin' using errcode = '42501';
  end if;
  address := lower(btrim(address));
  if address is null or length(address) > 254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid client email address';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 518391));
  if (select count(*) from public.company_client_invites i where i.invited_by = actor
        and i.invited_at > now() - interval '1 hour') >= 25 then
    raise exception 'Invitation limit reached. Try again in an hour.';
  end if;
  if exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where lower(u.email) = address and (p.role in ('admin', 'super_admin') or (p.role = 'manager' and p.is_active))
  ) then raise exception 'This address already has staff access'; end if;

  insert into public.company_client_invites (client_id, email, invited_by)
  values (company, address, actor)
  on conflict (client_id, email) do update set invited_at = now(), invited_by = actor,
    expires_at = now() + interval '7 days'
  where company_client_invites.accepted_at is null
    and company_client_invites.invited_at <= now() - interval '60 seconds'
  returning client_id into invited;
  if invited is null then raise exception 'This client already has access or was invited recently'; end if;
  select name into company_name from public.clients where id = company;
  return company_name;
end;
$$;

create or replace function public.register_company_page(
  target_company uuid, network public.social_platform, page_name text, url text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  host_pattern text;
  page_id uuid;
begin
  if not suite_private.manages_client(auth.uid(), target_company) then
    raise exception 'Only admins can add pages' using errcode = '42501';
  end if;
  host_pattern := case network
    when 'facebook' then '(www\.|m\.)?facebook\.com'
    when 'instagram' then '(www\.)?instagram\.com'
    when 'threads' then '(www\.)?threads\.(com|net)'
    when 'linkedin' then '(www\.)?linkedin\.com'
    when 'tiktok' then '(www\.)?tiktok\.com'
    when 'youtube' then '(www\.|m\.)?youtube\.com'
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
    case network when 'instagram' then 'professional' when 'linkedin' then 'organization'
      when 'tiktok' then 'profile' when 'threads' then 'profile' else 'page' end,
    url, auth.uid(), now()
  ) on conflict (client_id, platform, external_account_id) do nothing returning id into page_id;
  if page_id is null then raise exception 'This page is already listed in this company'; end if;
  return page_id;
end;
$$;

revoke all on function suite_private.client_membership(uuid, uuid) from public, anon, authenticated;
revoke all on function public.claim_company_client_access(), public.reserve_company_client_invite(uuid, uuid, text)
from public, anon, authenticated;
grant execute on function public.claim_company_client_access() to authenticated;
grant execute on function public.reserve_company_client_invite(uuid, uuid, text) to service_role;

commit;
