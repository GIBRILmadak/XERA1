-- Server-side credentials for XERA1 partner integrations.
-- The raw API secret is never stored. It is shown once by the admin API.

create table if not exists public.xera_partner_api_keys (
    id uuid primary key default gen_random_uuid(),
    label text not null check (char_length(trim(label)) between 2 and 100),
    integration_slug text not null check (integration_slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
    environment text not null check (environment in ('live', 'test')),
    key_prefix text not null unique,
    key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
    scopes text[] not null default '{}',
    rate_limit_per_minute integer not null default 120 check (rate_limit_per_minute between 1 and 600),
    expires_at timestamptz,
    last_used_at timestamptz,
    revoked_at timestamptz,
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint xera_partner_api_keys_scopes_valid check (
        scopes <@ array[
            'projects:read',
            'submissions:read',
            'submissions:review'
        ]::text[]
    )
);

create index if not exists xera_partner_api_keys_active_integration_idx
    on public.xera_partner_api_keys (integration_slug, environment)
    where revoked_at is null;

create table if not exists public.xera_partner_api_rate_windows (
    api_key_id uuid not null references public.xera_partner_api_keys(id) on delete cascade,
    window_start timestamptz not null,
    request_count integer not null default 0 check (request_count >= 0),
    primary key (api_key_id, window_start)
);

create table if not exists public.xera_partner_api_audit_logs (
    id bigint generated always as identity primary key,
    actor_id uuid references auth.users(id) on delete set null,
    api_key_id uuid references public.xera_partner_api_keys(id) on delete set null,
    action text not null check (action in ('key_created', 'key_rotated', 'key_revoked', 'key_updated')),
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

create index if not exists xera_partner_api_audit_logs_created_idx
    on public.xera_partner_api_audit_logs (created_at desc);

alter table public.xera_partner_api_keys enable row level security;
alter table public.xera_partner_api_rate_windows enable row level security;
alter table public.xera_partner_api_audit_logs enable row level security;

revoke all on public.xera_partner_api_keys from anon, authenticated;
revoke all on public.xera_partner_api_rate_windows from anon, authenticated;
revoke all on public.xera_partner_api_audit_logs from anon, authenticated;
grant all on public.xera_partner_api_keys to service_role;
grant all on public.xera_partner_api_rate_windows to service_role;
grant all on public.xera_partner_api_audit_logs to service_role;
grant usage, select on sequence public.xera_partner_api_audit_logs_id_seq to service_role;

-- A creator explicitly submits an ARC before a partner can read it. The ARC's
-- own progress status remains separate from the partner's editorial decision.
create table if not exists public.xera_partner_submissions (
    id uuid primary key default gen_random_uuid(),
    integration_slug text not null check (integration_slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
    project_id uuid not null references public.arcs(id) on delete cascade,
    owner_user_id uuid not null references auth.users(id) on delete cascade,
    status text not null default 'submitted' check (status in (
        'submitted', 'under_review', 'approved', 'changes_requested',
        'rejected', 'published', 'withdrawn'
    )),
    creator_note text check (creator_note is null or char_length(creator_note) <= 2000),
    review_note text check (review_note is null or char_length(review_note) <= 2000),
    external_reference text check (external_reference is null or char_length(external_reference) <= 255),
    submitted_at timestamptz not null default now(),
    reviewed_at timestamptz,
    published_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (integration_slug, project_id)
);

create index if not exists xera_partner_submissions_partner_status_idx
    on public.xera_partner_submissions (integration_slug, status, submitted_at desc);
create index if not exists xera_partner_submissions_owner_idx
    on public.xera_partner_submissions (owner_user_id, submitted_at desc);

create table if not exists public.xera_partner_submission_audit_logs (
    id bigint generated always as identity primary key,
    submission_id uuid references public.xera_partner_submissions(id) on delete set null,
    actor_type text not null check (actor_type in ('creator', 'partner_api', 'xera_admin')),
    actor_id uuid references auth.users(id) on delete set null,
    api_key_id uuid references public.xera_partner_api_keys(id) on delete set null,
    integration_slug text not null,
    previous_status text,
    next_status text not null,
    note text,
    created_at timestamptz not null default now()
);
create index if not exists xera_partner_submission_audit_created_idx
    on public.xera_partner_submission_audit_logs (submission_id, created_at desc);

alter table public.xera_partner_submissions enable row level security;
alter table public.xera_partner_submission_audit_logs enable row level security;
revoke all on public.xera_partner_submissions from anon, authenticated;
revoke all on public.xera_partner_submission_audit_logs from anon, authenticated;
grant all on public.xera_partner_submissions to service_role;
grant all on public.xera_partner_submission_audit_logs to service_role;
grant usage, select on sequence public.xera_partner_submission_audit_logs_id_seq to service_role;

create or replace function public.submit_xera_partner_project(
    p_project_id uuid,
    p_user_id uuid,
    p_note text
)
returns setof public.xera_partner_submissions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_arc public.arcs%rowtype;
    v_existing public.xera_partner_submissions%rowtype;
    v_submission public.xera_partner_submissions%rowtype;
begin
    if p_project_id is null or p_user_id is null or char_length(coalesce(p_note, '')) > 2000 then
        raise exception 'Invalid partner submission' using errcode = '22023';
    end if;

    select * into v_arc from public.arcs where id = p_project_id for share;
    if not found or v_arc.user_id <> p_user_id or v_arc.page_id is not null or v_arc.status = 'deleted' then
        raise exception 'Project is not eligible for partner submission' using errcode = '42501';
    end if;

    select * into v_existing from public.xera_partner_submissions
    where integration_slug = 'findinrdc' and project_id = p_project_id for update;
    if found and v_existing.status not in ('rejected', 'changes_requested', 'withdrawn') then
        raise exception 'Project already has an active submission' using errcode = '23505';
    end if;

    if v_existing.id is null then
        insert into public.xera_partner_submissions (
            integration_slug, project_id, owner_user_id, status, creator_note,
            submitted_at, created_at, updated_at
        ) values (
            'findinrdc', p_project_id, p_user_id, 'submitted', nullif(trim(p_note), ''),
            now(), now(), now()
        ) returning * into v_submission;
    else
        update public.xera_partner_submissions set
            owner_user_id = p_user_id,
            status = 'submitted',
            creator_note = nullif(trim(p_note), ''),
            review_note = null,
            external_reference = null,
            submitted_at = now(),
            reviewed_at = null,
            published_at = null,
            updated_at = now()
        where id = v_existing.id returning * into v_submission;
    end if;

    insert into public.xera_partner_submission_audit_logs (
        submission_id, actor_type, actor_id, integration_slug, previous_status, next_status
    ) values (
        v_submission.id, 'creator', p_user_id, 'findinrdc', v_existing.status, 'submitted'
    );
    return next v_submission;
end;
$$;

create or replace function public.review_xera_partner_submission(
    p_submission_id uuid,
    p_api_key_id uuid,
    p_integration_slug text,
    p_next_status text,
    p_review_note text,
    p_external_reference text
)
returns setof public.xera_partner_submissions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_current public.xera_partner_submissions%rowtype;
    v_updated public.xera_partner_submissions%rowtype;
    v_allowed boolean := false;
begin
    if p_submission_id is null or p_api_key_id is null
        or p_integration_slug !~ '^[a-z0-9][a-z0-9-]{1,48}$'
        or p_next_status not in ('under_review', 'approved', 'changes_requested', 'rejected', 'published')
        or char_length(coalesce(p_review_note, '')) > 2000
        or char_length(coalesce(p_external_reference, '')) > 255 then
        raise exception 'Invalid partner review' using errcode = '22023';
    end if;

    select * into v_current from public.xera_partner_submissions
    where id = p_submission_id and integration_slug = p_integration_slug for update;
    if not found then return; end if;

    v_allowed := case v_current.status
        when 'submitted' then p_next_status in ('under_review', 'approved', 'changes_requested', 'rejected')
        when 'under_review' then p_next_status in ('approved', 'changes_requested', 'rejected')
        when 'changes_requested' then p_next_status in ('under_review', 'approved', 'rejected')
        when 'approved' then p_next_status = 'published'
        else false
    end;
    if not v_allowed then
        raise exception 'Invalid partner submission status transition' using errcode = '23514';
    end if;

    update public.xera_partner_submissions set
        status = p_next_status,
        review_note = nullif(trim(p_review_note), ''),
        external_reference = nullif(trim(p_external_reference), ''),
        reviewed_at = now(),
        published_at = case when p_next_status = 'published' then now() else null end,
        updated_at = now()
    where id = p_submission_id returning * into v_updated;

    insert into public.xera_partner_submission_audit_logs (
        submission_id, actor_type, api_key_id, integration_slug,
        previous_status, next_status, note
    ) values (
        v_updated.id, 'partner_api', p_api_key_id, p_integration_slug,
        v_current.status, p_next_status, nullif(trim(p_review_note), '')
    );
    return next v_updated;
end;
$$;

create or replace function public.withdraw_xera_partner_submission(
    p_project_id uuid,
    p_user_id uuid
)
returns setof public.xera_partner_submissions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_submission public.xera_partner_submissions%rowtype;
    v_updated public.xera_partner_submissions%rowtype;
begin
    if p_project_id is null or p_user_id is null then
        raise exception 'Invalid partner withdrawal' using errcode = '22023';
    end if;

    select * into v_submission from public.xera_partner_submissions
    where integration_slug = 'findinrdc' and project_id = p_project_id
      and owner_user_id = p_user_id for update;
    if not found then return; end if;
    if v_submission.status not in ('submitted', 'under_review', 'changes_requested', 'approved') then
        raise exception 'Partner submission cannot be withdrawn from current status' using errcode = '23514';
    end if;

    update public.xera_partner_submissions set
        status = 'withdrawn',
        updated_at = now()
    where id = v_submission.id returning * into v_updated;

    insert into public.xera_partner_submission_audit_logs (
        submission_id, actor_type, actor_id, integration_slug, previous_status, next_status
    ) values (
        v_updated.id, 'creator', p_user_id, 'findinrdc', v_submission.status, 'withdrawn'
    );
    return next v_updated;
end;
$$;

revoke all on function public.submit_xera_partner_project(uuid, uuid, text)
    from public, anon, authenticated;
revoke all on function public.review_xera_partner_submission(uuid, uuid, text, text, text, text)
    from public, anon, authenticated;
revoke all on function public.withdraw_xera_partner_submission(uuid, uuid)
    from public, anon, authenticated;
grant execute on function public.submit_xera_partner_project(uuid, uuid, text)
    to service_role;
grant execute on function public.review_xera_partner_submission(uuid, uuid, text, text, text, text)
    to service_role;
grant execute on function public.withdraw_xera_partner_submission(uuid, uuid)
    to service_role;

create or replace function public.consume_xera_partner_api_rate_limit(
    p_api_key_id uuid,
    p_limit integer
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_window_start timestamptz := date_trunc('minute', clock_timestamp());
    v_count integer;
begin
    if p_api_key_id is null or p_limit is null or p_limit < 1 or p_limit > 600 then
        raise exception 'Invalid partner API rate limit request' using errcode = '22023';
    end if;

    insert into public.xera_partner_api_rate_windows (api_key_id, window_start, request_count)
    values (p_api_key_id, v_window_start, 1)
    on conflict (api_key_id, window_start)
    do update set request_count = public.xera_partner_api_rate_windows.request_count + 1
    returning request_count into v_count;

    -- Opportunistically prune old windows without adding a separate worker.
    if v_count = 1 and extract(minute from v_window_start)::integer % 15 = 0 then
        delete from public.xera_partner_api_rate_windows
        where api_key_id = p_api_key_id
          and window_start < v_window_start - interval '2 days';
    end if;

    return v_count;
end;
$$;

revoke all on function public.consume_xera_partner_api_rate_limit(uuid, integer)
    from public, anon, authenticated;
grant execute on function public.consume_xera_partner_api_rate_limit(uuid, integer)
    to service_role;

-- Keep each API-key change and its audit event in one database transaction.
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
begin
    insert into public.xera_partner_api_keys (
        label, integration_slug, environment, key_prefix, key_hash, scopes,
        rate_limit_per_minute, expires_at, created_by
    ) values (
        p_label, p_integration_slug, p_environment, p_key_prefix, p_key_hash, p_scopes,
        p_rate_limit_per_minute, p_expires_at, p_actor_id
    ) returning * into v_key;

    insert into public.xera_partner_api_audit_logs (actor_id, api_key_id, action, metadata)
    values (p_actor_id, v_key.id, 'key_created', jsonb_build_object(
        'integration_slug', v_key.integration_slug,
        'environment', v_key.environment,
        'scopes', to_jsonb(v_key.scopes)
    ));
    return next v_key;
end;
$$;

create or replace function public.rotate_xera_partner_api_key(
    p_api_key_id uuid,
    p_expected_prefix text,
    p_key_prefix text,
    p_key_hash text,
    p_actor_id uuid
)
returns setof public.xera_partner_api_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_key public.xera_partner_api_keys%rowtype;
begin
    select * into v_key from public.xera_partner_api_keys
    where id = p_api_key_id and revoked_at is null for update;
    if not found or v_key.key_prefix <> p_expected_prefix then return; end if;

    update public.xera_partner_api_keys set
        key_prefix = p_key_prefix,
        key_hash = p_key_hash,
        last_used_at = null,
        updated_at = now()
    where id = p_api_key_id returning * into v_key;

    insert into public.xera_partner_api_audit_logs (actor_id, api_key_id, action, metadata)
    values (p_actor_id, v_key.id, 'key_rotated', jsonb_build_object(
        'integration_slug', v_key.integration_slug,
        'environment', v_key.environment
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
    v_fields text[];
begin
    if not coalesce(p_set_label, false)
        and not coalesce(p_set_scopes, false)
        and not coalesce(p_set_rate_limit, false)
        and not coalesce(p_set_expires_at, false) then
        raise exception 'No API key fields to update' using errcode = '22023';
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

create or replace function public.revoke_xera_partner_api_key(
    p_api_key_id uuid,
    p_actor_id uuid
)
returns setof public.xera_partner_api_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_key public.xera_partner_api_keys%rowtype;
begin
    update public.xera_partner_api_keys set
        revoked_at = now(),
        updated_at = now()
    where id = p_api_key_id and revoked_at is null
    returning * into v_key;
    if not found then return; end if;

    insert into public.xera_partner_api_audit_logs (actor_id, api_key_id, action, metadata)
    values (p_actor_id, v_key.id, 'key_revoked', jsonb_build_object('integration_slug', v_key.integration_slug));
    return next v_key;
end;
$$;

revoke all on function public.create_xera_partner_api_key(text, text, text, text, text, text[], integer, timestamptz, uuid)
    from public, anon, authenticated;
revoke all on function public.rotate_xera_partner_api_key(uuid, text, text, text, uuid)
    from public, anon, authenticated;
revoke all on function public.update_xera_partner_api_key(uuid, uuid, boolean, text, boolean, text[], boolean, integer, boolean, timestamptz)
    from public, anon, authenticated;
revoke all on function public.revoke_xera_partner_api_key(uuid, uuid)
    from public, anon, authenticated;
grant execute on function public.create_xera_partner_api_key(text, text, text, text, text, text[], integer, timestamptz, uuid)
    to service_role;
grant execute on function public.rotate_xera_partner_api_key(uuid, text, text, text, uuid)
    to service_role;
grant execute on function public.update_xera_partner_api_key(uuid, uuid, boolean, text, boolean, text[], boolean, integer, boolean, timestamptz)
    to service_role;
grant execute on function public.revoke_xera_partner_api_key(uuid, uuid)
    to service_role;
