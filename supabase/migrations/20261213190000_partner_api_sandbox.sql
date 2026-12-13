-- Isolated API test data and test credentials. Sandbox rows never reference a real ARC or user.
create table if not exists public.xera_partner_api_sandbox_submissions (
    id uuid primary key default gen_random_uuid(),
    partner_id uuid not null references public.xera_api_partners(id) on delete cascade,
    integration_slug text not null,
    fixture_key text not null,
    project_id uuid not null default gen_random_uuid(),
    status text not null check (status in (
        'submitted', 'under_review', 'approved', 'changes_requested',
        'rejected', 'published', 'withdrawal_requested', 'withdrawn'
    )),
    shared_fields text[] not null default array['project_core','project_progress','project_media','creator_profile','creator_message']::text[],
    consent_version text not null,
    creator_note text,
    review_note text,
    external_reference text,
    project_snapshot jsonb not null,
    creator_snapshot jsonb not null,
    submitted_at timestamptz not null default now(),
    reviewed_at timestamptz,
    published_at timestamptz,
    updated_at timestamptz not null default now(),
    unique (partner_id, fixture_key)
);
create index if not exists xera_partner_api_sandbox_partner_idx
    on public.xera_partner_api_sandbox_submissions (partner_id, submitted_at desc);

create table if not exists public.xera_partner_api_sandbox_events (
    id bigint generated always as identity primary key,
    partner_id uuid not null references public.xera_api_partners(id) on delete cascade,
    submission_id uuid not null references public.xera_partner_api_sandbox_submissions(id) on delete cascade,
    previous_status text,
    next_status text not null,
    note text,
    created_at timestamptz not null default now()
);
create index if not exists xera_partner_api_sandbox_events_idx
    on public.xera_partner_api_sandbox_events (partner_id, submission_id, id);

alter table public.xera_partner_api_sandbox_submissions enable row level security;
alter table public.xera_partner_api_sandbox_events enable row level security;
revoke all on public.xera_partner_api_sandbox_submissions from anon, authenticated;
revoke all on public.xera_partner_api_sandbox_events from anon, authenticated;
grant all on public.xera_partner_api_sandbox_submissions to service_role;
grant all on public.xera_partner_api_sandbox_events to service_role;
grant usage, select on sequence public.xera_partner_api_sandbox_events_id_seq to service_role;

create or replace function public.seed_xera_partner_api_sandbox_fixtures_for_partner(
    p_partner_id uuid,
    p_integration_slug text,
    p_consent_version text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_project_id uuid;
    v_id uuid;
    v_fixture record;
begin
    for v_fixture in
        select * from (values
            ('submitted', 'submitted', 'Une équipe explore une idée et partage ses premiers objectifs.'),
            ('under-review', 'under_review', 'Le dossier de démonstration est en cours d’examen.'),
            ('approved', 'approved', 'La proposition de démonstration a été approuvée.'),
            ('withdrawal-requested', 'withdrawal_requested', 'Cette fixture simule une demande de retrait.')
        ) as fixture(fixture_key, status, description)
    loop
        v_project_id := gen_random_uuid();
        insert into public.xera_partner_api_sandbox_submissions (
            partner_id, integration_slug, fixture_key, project_id, status,
            consent_version, creator_note, review_note, external_reference,
            project_snapshot, creator_snapshot, submitted_at, reviewed_at, published_at
        ) values (
            p_partner_id, p_integration_slug, v_fixture.fixture_key, v_project_id,
            v_fixture.status, coalesce(p_consent_version, '1.0'),
            'Message fictif : voici le contexte de démonstration.',
            case when v_fixture.status = 'under_review' then 'Note de revue fictive pour tester la lecture.' else null end,
            case when v_fixture.status = 'approved' then 'DEMO-' || upper(substr(replace(v_project_id::text, '-', ''), 1, 8)) else null end,
            jsonb_build_object(
                'title', 'Projet de démonstration XERA1',
                'goal', 'Tester l’intégration partenaire sans donnée réelle.',
                'description', v_fixture.description,
                'status', 'in_progress',
                'stage_level', 'prototype',
                'milestones', jsonb_build_array('Premier jalon fictif', 'Deuxième jalon fictif'),
                'media_url', null,
                'created_at', now(),
                'updated_at', now()
            ),
            jsonb_build_object('name', 'Créateur de démonstration', 'avatar', null),
            now() - interval '1 day',
            case when v_fixture.status in ('under_review', 'approved') then now() - interval '2 hours' else null end,
            null
        ) returning id into v_id;
        insert into public.xera_partner_api_sandbox_events (
            partner_id, submission_id, previous_status, next_status, note
        ) values (p_partner_id, v_id, null, v_fixture.status, 'Fixture synthétique générée pour les tests API.');
    end loop;
end;
$$;

revoke all on function public.seed_xera_partner_api_sandbox_fixtures_for_partner(uuid, text, text)
    from public, anon, authenticated;

create or replace function public.seed_xera_partner_api_sandbox_fixtures()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    perform public.seed_xera_partner_api_sandbox_fixtures_for_partner(
        new.id, new.integration_slug, new.consent_version
    );
    return new;
end;
$$;

drop trigger if exists xera_partner_api_seed_sandbox on public.xera_api_partners;
create trigger xera_partner_api_seed_sandbox
after insert on public.xera_api_partners
for each row execute function public.seed_xera_partner_api_sandbox_fixtures();

do $$
declare
    v_partner record;
begin
    for v_partner in select * from public.xera_api_partners loop
        if not exists (
            select 1 from public.xera_partner_api_sandbox_submissions s
            where s.partner_id = v_partner.id and s.fixture_key = 'submitted'
        ) then
            perform public.seed_xera_partner_api_sandbox_fixtures_for_partner(
                v_partner.id, v_partner.integration_slug, v_partner.consent_version
            );
        end if;
    end loop;
end;
$$;

create or replace function public.review_xera_partner_api_sandbox_submission(
    p_submission_id uuid,
    p_partner_id uuid,
    p_next_status text,
    p_review_note text,
    p_external_reference text
)
returns setof public.xera_partner_api_sandbox_submissions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_current public.xera_partner_api_sandbox_submissions%rowtype;
    v_updated public.xera_partner_api_sandbox_submissions%rowtype;
    v_allowed boolean := false;
begin
    if p_submission_id is null or p_partner_id is null
        or p_next_status not in ('under_review', 'approved', 'changes_requested', 'rejected', 'published', 'withdrawn')
        or char_length(coalesce(p_review_note, '')) > 2000
        or char_length(coalesce(p_external_reference, '')) > 255 then
        raise exception 'Invalid sandbox review' using errcode = '22023';
    end if;
    select * into v_current from public.xera_partner_api_sandbox_submissions
    where id = p_submission_id and partner_id = p_partner_id for update;
    if not found then return; end if;
    v_allowed := case v_current.status
        when 'submitted' then p_next_status in ('under_review', 'approved', 'changes_requested', 'rejected')
        when 'under_review' then p_next_status in ('approved', 'changes_requested', 'rejected')
        when 'changes_requested' then p_next_status in ('under_review', 'approved', 'rejected')
        when 'approved' then p_next_status = 'published'
        when 'withdrawal_requested' then p_next_status = 'withdrawn'
        else false
    end;
    if not v_allowed then
        raise exception 'Invalid sandbox status transition' using errcode = '23514';
    end if;
    update public.xera_partner_api_sandbox_submissions set
        status = p_next_status,
        review_note = nullif(trim(p_review_note), ''),
        external_reference = nullif(trim(p_external_reference), ''),
        reviewed_at = now(),
        published_at = case when p_next_status = 'published' then now() else published_at end,
        updated_at = now()
    where id = p_submission_id returning * into v_updated;
    insert into public.xera_partner_api_sandbox_events (
        partner_id, submission_id, previous_status, next_status, note
    ) values (p_partner_id, v_updated.id, v_current.status, p_next_status, nullif(trim(p_review_note), ''));
    return next v_updated;
end;
$$;

revoke all on function public.review_xera_partner_api_sandbox_submission(uuid, uuid, text, text, text)
    from public, anon, authenticated;
grant execute on function public.review_xera_partner_api_sandbox_submission(uuid, uuid, text, text, text)
    to service_role;

-- This is the only key-minting route. Test tokens remain partner-scoped and
-- follow exactly the same key, scope, expiry, revocation and rate-limit checks.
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
    if p_environment not in ('live', 'test') then
        raise exception 'Unknown API environment' using errcode = '23514';
    end if;
    if not (p_scopes <@ v_partner.allowed_scopes)
        or p_rate_limit_per_minute > v_partner.max_rate_limit_per_minute then
        raise exception 'Key permissions or rate limit exceed partner policy' using errcode = '23514';
    end if;
    insert into public.xera_partner_api_keys (
        partner_id, label, integration_slug, environment, key_prefix, key_hash,
        scopes, rate_limit_per_minute, expires_at, created_by
    ) values (
        v_partner.id, p_label, p_integration_slug, p_environment, p_key_prefix,
        p_key_hash, p_scopes, p_rate_limit_per_minute, p_expires_at, p_actor_id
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

