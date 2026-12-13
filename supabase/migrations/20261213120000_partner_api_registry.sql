-- First-class partner registry for the XERA1 server-to-server API.
-- Existing integrations are backfilled as active so deployed credentials
-- continue to work after this migration.

create table if not exists public.xera_api_partners (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(trim(name)) between 2 and 120),
    integration_slug text not null unique check (integration_slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
    contact_email text check (contact_email is null or char_length(contact_email) <= 254),
    description text check (description is null or char_length(description) <= 2000),
    status text not null default 'pending' check (status in ('pending', 'active', 'suspended', 'terminated')),
    allowed_scopes text[] not null default array['projects:read', 'submissions:read']::text[],
    default_rate_limit_per_minute integer not null default 120 check (default_rate_limit_per_minute between 1 and 600),
    max_rate_limit_per_minute integer not null default 600 check (max_rate_limit_per_minute between 1 and 600),
    created_by uuid references auth.users(id) on delete set null,
    updated_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint xera_api_partners_scopes_valid check (
        allowed_scopes <@ array[
            'projects:read', 'submissions:read', 'submissions:review'
        ]::text[]
        and cardinality(allowed_scopes) > 0
    ),
    constraint xera_api_partners_default_rate_valid check (
        default_rate_limit_per_minute <= max_rate_limit_per_minute
    )
);

alter table public.xera_api_partners enable row level security;
revoke all on public.xera_api_partners from anon, authenticated;
grant all on public.xera_api_partners to service_role;

-- Backfill partner records from both credentials and submissions before
-- adding the non-null foreign key. Existing FindInRDC integration stays live.
insert into public.xera_api_partners (name, integration_slug, status, allowed_scopes)
select
    case when integration_slug = 'findinrdc' then 'FindInRDC'
         else initcap(replace(integration_slug, '-', ' ')) end,
    integration_slug,
    'active',
    array['projects:read', 'submissions:read', 'submissions:review']::text[]
from (
    select integration_slug from public.xera_partner_api_keys
    union
    select integration_slug from public.xera_partner_submissions
) as integrations
on conflict (integration_slug) do nothing;

alter table public.xera_partner_api_keys
    add column if not exists partner_id uuid;

update public.xera_partner_api_keys as api_key
set partner_id = partner.id
from public.xera_api_partners as partner
where partner.integration_slug = api_key.integration_slug
  and api_key.partner_id is null;

alter table public.xera_partner_api_keys
    alter column partner_id set not null;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'xera_partner_api_keys_partner_id_fkey'
          and conrelid = 'public.xera_partner_api_keys'::regclass
    ) then
        alter table public.xera_partner_api_keys
            add constraint xera_partner_api_keys_partner_id_fkey
            foreign key (partner_id) references public.xera_api_partners(id)
            on delete restrict;
    end if;
end;
$$;

create index if not exists xera_partner_api_keys_partner_idx
    on public.xera_partner_api_keys (partner_id, created_at desc);

alter table public.xera_partner_api_audit_logs
    drop constraint if exists xera_partner_api_audit_logs_action_check;
alter table public.xera_partner_api_audit_logs
    add constraint xera_partner_api_audit_logs_action_check check (action in (
        'key_created', 'key_rotated', 'key_revoked', 'key_updated',
        'partner_created', 'partner_updated'
    ));

-- Partner mutations and their audit entries are atomic. Slugs are permanent
-- identifiers; changing a display name never moves existing submissions.
create or replace function public.create_xera_api_partner(
    p_name text,
    p_integration_slug text,
    p_contact_email text,
    p_description text,
    p_status text,
    p_allowed_scopes text[],
    p_default_rate_limit_per_minute integer,
    p_max_rate_limit_per_minute integer,
    p_actor_id uuid
)
returns setof public.xera_api_partners
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_partner public.xera_api_partners%rowtype;
begin
    if p_status not in ('pending', 'active') then
        raise exception 'Invalid initial partner status' using errcode = '22023';
    end if;
    insert into public.xera_api_partners (
        name, integration_slug, contact_email, description, status,
        allowed_scopes, default_rate_limit_per_minute,
        max_rate_limit_per_minute, created_by, updated_by
    ) values (
        p_name, p_integration_slug, nullif(trim(p_contact_email), ''),
        nullif(trim(p_description), ''), p_status, p_allowed_scopes,
        p_default_rate_limit_per_minute, p_max_rate_limit_per_minute,
        p_actor_id, p_actor_id
    ) returning * into v_partner;

    insert into public.xera_partner_api_audit_logs (actor_id, action, metadata)
    values (p_actor_id, 'partner_created', jsonb_build_object(
        'partner_id', v_partner.id,
        'integration_slug', v_partner.integration_slug,
        'status', v_partner.status
    ));
    return next v_partner;
end;
$$;

create or replace function public.update_xera_api_partner(
    p_partner_id uuid,
    p_actor_id uuid,
    p_set_name boolean,
    p_name text,
    p_set_contact_email boolean,
    p_contact_email text,
    p_set_description boolean,
    p_description text,
    p_set_status boolean,
    p_status text,
    p_set_allowed_scopes boolean,
    p_allowed_scopes text[],
    p_set_default_rate_limit boolean,
    p_default_rate_limit_per_minute integer,
    p_set_max_rate_limit boolean,
    p_max_rate_limit_per_minute integer
)
returns setof public.xera_api_partners
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_partner public.xera_api_partners%rowtype;
    v_fields text[];
begin
    if not coalesce(p_set_name, false)
        and not coalesce(p_set_contact_email, false)
        and not coalesce(p_set_description, false)
        and not coalesce(p_set_status, false)
        and not coalesce(p_set_allowed_scopes, false)
        and not coalesce(p_set_default_rate_limit, false)
        and not coalesce(p_set_max_rate_limit, false) then
        raise exception 'No partner fields to update' using errcode = '22023';
    end if;

    if coalesce(p_set_allowed_scopes, false) and exists (
        select 1 from public.xera_partner_api_keys k
        where k.partner_id = p_partner_id
          and k.revoked_at is null
          and not (k.scopes <@ p_allowed_scopes)
    ) then
        raise exception 'Revoke or narrow active keys before removing their scopes'
            using errcode = '23514';
    end if;

    update public.xera_api_partners set
        name = case when p_set_name then p_name else name end,
        contact_email = case when p_set_contact_email then nullif(trim(p_contact_email), '') else contact_email end,
        description = case when p_set_description then nullif(trim(p_description), '') else description end,
        status = case when p_set_status then p_status else status end,
        allowed_scopes = case when p_set_allowed_scopes then p_allowed_scopes else allowed_scopes end,
        default_rate_limit_per_minute = case when p_set_default_rate_limit then p_default_rate_limit_per_minute else default_rate_limit_per_minute end,
        max_rate_limit_per_minute = case when p_set_max_rate_limit then p_max_rate_limit_per_minute else max_rate_limit_per_minute end,
        updated_by = p_actor_id,
        updated_at = now()
    where id = p_partner_id and status <> 'terminated'
    returning * into v_partner;
    if not found then return; end if;

    v_fields := array_remove(ARRAY[
        case when p_set_name then 'name' end,
        case when p_set_contact_email then 'contact_email' end,
        case when p_set_description then 'description' end,
        case when p_set_status then 'status' end,
        case when p_set_allowed_scopes then 'allowed_scopes' end,
        case when p_set_default_rate_limit then 'default_rate_limit_per_minute' end,
        case when p_set_max_rate_limit then 'max_rate_limit_per_minute' end
    ]::text[], null::text);
    insert into public.xera_partner_api_audit_logs (actor_id, action, metadata)
    values (p_actor_id, 'partner_updated', jsonb_build_object(
        'partner_id', v_partner.id,
        'integration_slug', v_partner.integration_slug,
        'changed_fields', to_jsonb(v_fields),
        'status', v_partner.status
    ));
    return next v_partner;
end;
$$;

-- Guard the write path too: a programming mistake in the HTTP handler must
-- not mint credentials for an unknown, pending, suspended or over-scoped app.
create or replace function public.create_xera_partner_api_key(
    p_label text,
    p_integration_slug text,
    p_environment text,
    p_key_prefix text,
    p_key_hash text,
    p_scopes text[],
    p_rate_limit_per_minute integer,
    p_expires_at timestamptz,
    p_actor_id uuid
)
returns setof public.xera_partner_api_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_key public.xera_partner_api_keys%rowtype;
    v_partner public.xera_api_partners%rowtype;
begin
    select * into v_partner from public.xera_api_partners
    where integration_slug = p_integration_slug for share;
    if not found or v_partner.status <> 'active' then
        raise exception 'Partner is not active' using errcode = '23514';
    end if;
    if p_environment <> 'live' then
        raise exception 'Only isolated live environment is currently supported' using errcode = '23514';
    end if;
    if not (p_scopes <@ v_partner.allowed_scopes)
        or p_rate_limit_per_minute > v_partner.max_rate_limit_per_minute then
        raise exception 'Key permissions or rate limit exceed partner policy' using errcode = '23514';
    end if;

    insert into public.xera_partner_api_keys (
        partner_id, label, integration_slug, environment, key_prefix, key_hash,
        scopes, rate_limit_per_minute, expires_at, created_by
    ) values (
        v_partner.id, p_label, p_integration_slug, p_environment,
        p_key_prefix, p_key_hash, p_scopes, p_rate_limit_per_minute,
        p_expires_at, p_actor_id
    ) returning * into v_key;

    insert into public.xera_partner_api_audit_logs (actor_id, api_key_id, action, metadata)
    values (p_actor_id, v_key.id, 'key_created', jsonb_build_object(
        'partner_id', v_partner.id,
        'integration_slug', v_key.integration_slug,
        'environment', v_key.environment,
        'scopes', to_jsonb(v_key.scopes)
    ));
    return next v_key;
end;
$$;

create or replace function public.update_xera_partner_api_key(
    p_api_key_id uuid,
    p_actor_id uuid,
    p_set_label boolean,
    p_label text,
    p_set_scopes boolean,
    p_scopes text[],
    p_set_rate_limit boolean,
    p_rate_limit_per_minute integer,
    p_set_expires_at boolean,
    p_expires_at timestamptz
)
returns setof public.xera_partner_api_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_key public.xera_partner_api_keys%rowtype;
    v_partner public.xera_api_partners%rowtype;
    v_fields text[];
begin
    if not coalesce(p_set_label, false)
        and not coalesce(p_set_scopes, false)
        and not coalesce(p_set_rate_limit, false)
        and not coalesce(p_set_expires_at, false) then
        raise exception 'No API key fields to update' using errcode = '22023';
    end if;

    if coalesce(p_set_scopes, false) or coalesce(p_set_rate_limit, false) then
        -- Serialize policy edits with partner edits so a concurrent change
        -- cannot leave a key outside its partner's permissions or rate cap.
        select p.* into v_partner
        from public.xera_api_partners p
        join public.xera_partner_api_keys k on k.partner_id = p.id
        where k.id = p_api_key_id and p.status = 'active'
        for share of p;
        if not found then return; end if;
        if coalesce(p_set_scopes, false) and not (p_scopes <@ v_partner.allowed_scopes) then
            raise exception 'Key permissions exceed partner policy' using errcode = '23514';
        end if;
        if coalesce(p_set_rate_limit, false)
            and p_rate_limit_per_minute > v_partner.max_rate_limit_per_minute then
            raise exception 'Key rate limit exceeds partner policy' using errcode = '23514';
        end if;
    end if;

    update public.xera_partner_api_keys set
        label = case when p_set_label then p_label else label end,
        scopes = case when p_set_scopes then p_scopes else scopes end,
        rate_limit_per_minute = case when p_set_rate_limit then p_rate_limit_per_minute else rate_limit_per_minute end,
        expires_at = case when p_set_expires_at then p_expires_at else expires_at end,
        updated_at = now()
    where id = p_api_key_id and revoked_at is null
    returning * into v_key;
    if not found then return; end if;

    v_fields := array_remove(ARRAY[
        case when p_set_label then 'label' end,
        case when p_set_scopes then 'scopes' end,
        case when p_set_rate_limit then 'rate_limit_per_minute' end,
        case when p_set_expires_at then 'expires_at' end
    ]::text[], null::text);
    insert into public.xera_partner_api_audit_logs (actor_id, api_key_id, action, metadata)
    values (p_actor_id, v_key.id, 'key_updated', jsonb_build_object('changed_fields', to_jsonb(v_fields)));
    return next v_key;
end;
$$;

revoke all on function public.create_xera_api_partner(text, text, text, text, text, text[], integer, integer, uuid)
    from public, anon, authenticated;
revoke all on function public.update_xera_api_partner(uuid, uuid, boolean, text, boolean, text, boolean, text, boolean, text, boolean, text[], boolean, integer, boolean, integer)
    from public, anon, authenticated;
revoke all on function public.create_xera_partner_api_key(text, text, text, text, text, text[], integer, timestamptz, uuid)
    from public, anon, authenticated;
revoke all on function public.update_xera_partner_api_key(uuid, uuid, boolean, text, boolean, text[], boolean, integer, boolean, timestamptz)
    from public, anon, authenticated;
grant execute on function public.create_xera_api_partner(text, text, text, text, text, text[], integer, integer, uuid)
    to service_role;
grant execute on function public.update_xera_api_partner(uuid, uuid, boolean, text, boolean, text, boolean, text, boolean, text, boolean, text[], boolean, integer, boolean, integer)
    to service_role;
grant execute on function public.create_xera_partner_api_key(text, text, text, text, text, text[], integer, timestamptz, uuid)
    to service_role;
grant execute on function public.update_xera_partner_api_key(uuid, uuid, boolean, text, boolean, text[], boolean, integer, boolean, timestamptz)
    to service_role;
