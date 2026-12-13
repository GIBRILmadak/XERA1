-- General partner onboarding, explicit field-level consent, and XERA1 provenance.

alter table public.xera_api_partners
    add column if not exists website_url text,
    add column if not exists logo_url text,
    add column if not exists privacy_policy_url text,
    add column if not exists sharing_purpose text,
    add column if not exists requested_data_fields text[] not null default array['project_core']::text[],
    add column if not exists consent_version text not null default '1.0',
    add column if not exists creator_submission_enabled boolean not null default false;

alter table public.xera_partner_api_keys
    drop constraint if exists xera_partner_api_keys_scopes_valid;
alter table public.xera_partner_api_keys
    add constraint xera_partner_api_keys_scopes_valid check (
        scopes <@ array[
            'projects:read',
            'progress:read',
            'media:read',
            'profiles:read',
            'submissions:read',
            'submissions:events:read',
            'submissions:review'
        ]::text[]
    );

alter table public.xera_api_partners
    drop constraint if exists xera_api_partners_scopes_valid;
alter table public.xera_api_partners
    add constraint xera_api_partners_scopes_valid check (
        allowed_scopes <@ array[
            'projects:read',
            'progress:read',
            'media:read',
            'profiles:read',
            'submissions:read',
            'submissions:events:read',
            'submissions:review'
        ]::text[]
        and cardinality(allowed_scopes) > 0
    );

alter table public.xera_api_partners
    add constraint xera_api_partners_requested_data_valid check (
        requested_data_fields <@ array[
            'project_core', 'project_progress', 'project_media',
            'creator_profile', 'creator_message'
        ]::text[]
        and 'project_core' = any(requested_data_fields)
        and ('project_core' <> all(requested_data_fields) or 'projects:read' = any(allowed_scopes))
        and ('project_progress' <> all(requested_data_fields) or 'progress:read' = any(allowed_scopes))
        and ('project_media' <> all(requested_data_fields) or 'media:read' = any(allowed_scopes))
        and ('creator_profile' <> all(requested_data_fields) or 'profiles:read' = any(allowed_scopes))
        and ('creator_message' <> all(requested_data_fields) or 'submissions:read' = any(allowed_scopes))
    );

alter table public.xera_api_partners
    add constraint xera_api_partners_brand_urls_https check (
        (website_url is null or website_url ~ '^https://')
        and (logo_url is null or logo_url ~ '^https://')
        and (privacy_policy_url is null or privacy_policy_url ~ '^https://')
    );

alter table public.xera_api_partners
    add constraint xera_api_partners_creator_sharing_ready check (
        not creator_submission_enabled or (
            nullif(trim(sharing_purpose), '') is not null
            and privacy_policy_url is not null
        )
    );

-- Existing keys could read event history through submissions:read. Preserve
-- that access while making it independently grantable to future keys.
update public.xera_api_partners
set allowed_scopes = array_append(allowed_scopes, 'submissions:events:read')
where 'submissions:read' = any(allowed_scopes)
  and not ('submissions:events:read' = any(allowed_scopes));

update public.xera_partner_api_keys
set scopes = array_append(scopes, 'submissions:events:read'), updated_at = now()
where revoked_at is null
  and 'submissions:read' = any(scopes)
  and not ('submissions:events:read' = any(scopes));

alter table public.xera_partner_submissions
    add column if not exists shared_fields text[] not null default array['project_core']::text[],
    add column if not exists consent_version text,
    add column if not exists consented_at timestamptz,
    add column if not exists consented_by uuid references auth.users(id) on delete set null;

alter table public.xera_partner_submissions
    drop constraint if exists xera_partner_submissions_status_check;
alter table public.xera_partner_submissions
    add constraint xera_partner_submissions_status_check check (status in (
        'submitted', 'under_review', 'approved', 'changes_requested',
        'rejected', 'published', 'withdrawal_requested', 'withdrawn'
    ));

alter table public.xera_partner_submissions
    add constraint xera_partner_submissions_shared_fields_valid check (
        shared_fields <@ array[
            'project_core', 'project_progress', 'project_media',
            'creator_profile', 'creator_message'
        ]::text[]
        and 'project_core' = any(shared_fields)
    );

update public.xera_partner_submissions
set shared_fields = case
        when creator_note is null then array['project_core', 'project_progress', 'project_media']::text[]
        else array['project_core', 'project_progress', 'project_media', 'creator_message']::text[]
    end,
    consent_version = coalesce(consent_version, 'legacy-findin-v1'),
    consented_at = coalesce(consented_at, submitted_at),
    consented_by = coalesce(consented_by, owner_user_id)
where consented_at is null or consent_version is null;

create index if not exists xera_partner_submissions_partner_consent_idx
    on public.xera_partner_submissions (integration_slug, consented_at desc);

-- A previous registry backfill could have inserted FindInRDC as active. The
-- contract is still pending, so pause the integration and require an explicit
-- admin review before it becomes visible to creators or key creation resumes.
insert into public.xera_api_partners (
    name, integration_slug, status, allowed_scopes, requested_data_fields,
    sharing_purpose, consent_version, creator_submission_enabled
)
values (
    'FindInRDC', 'findinrdc', 'pending',
    array['projects:read', 'progress:read', 'media:read', 'submissions:read', 'submissions:events:read', 'submissions:review']::text[],
    array['project_core', 'project_progress', 'project_media']::text[],
    'Examen éditorial et éventuelle publication des projets transmis par leur créateur.',
    '1.0', false
)
on conflict (integration_slug) do update set
    status = case when public.xera_api_partners.status = 'terminated' then 'terminated' else 'pending' end,
    allowed_scopes = array(
        select distinct scope
        from unnest(public.xera_api_partners.allowed_scopes || excluded.allowed_scopes) as scope
        order by scope
    ),
    requested_data_fields = excluded.requested_data_fields,
    sharing_purpose = coalesce(public.xera_api_partners.sharing_purpose, excluded.sharing_purpose),
    consent_version = coalesce(public.xera_api_partners.consent_version, excluded.consent_version),
    creator_submission_enabled = false,
    updated_at = now();

create or replace function public.create_xera_api_partner_v2(
    p_name text,
    p_integration_slug text,
    p_contact_email text,
    p_description text,
    p_website_url text,
    p_logo_url text,
    p_privacy_policy_url text,
    p_sharing_purpose text,
    p_status text,
    p_allowed_scopes text[],
    p_requested_data_fields text[],
    p_consent_version text,
    p_creator_submission_enabled boolean,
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
        name, integration_slug, contact_email, description, website_url, logo_url,
        privacy_policy_url, sharing_purpose, status, allowed_scopes,
        requested_data_fields, consent_version, creator_submission_enabled,
        default_rate_limit_per_minute, max_rate_limit_per_minute,
        created_by, updated_by
    ) values (
        p_name, p_integration_slug, nullif(trim(p_contact_email), ''),
        nullif(trim(p_description), ''), nullif(trim(p_website_url), ''),
        nullif(trim(p_logo_url), ''), nullif(trim(p_privacy_policy_url), ''),
        nullif(trim(p_sharing_purpose), ''), p_status, p_allowed_scopes,
        p_requested_data_fields, coalesce(nullif(trim(p_consent_version), ''), '1.0'),
        coalesce(p_creator_submission_enabled, false),
        p_default_rate_limit_per_minute, p_max_rate_limit_per_minute,
        p_actor_id, p_actor_id
    ) returning * into v_partner;

    insert into public.xera_partner_api_audit_logs (actor_id, action, metadata)
    values (p_actor_id, 'partner_created', jsonb_build_object(
        'partner_id', v_partner.id,
        'integration_slug', v_partner.integration_slug,
        'status', v_partner.status,
        'allowed_scopes', to_jsonb(v_partner.allowed_scopes),
        'requested_data_fields', to_jsonb(v_partner.requested_data_fields)
    ));
    return next v_partner;
end;
$$;

create or replace function public.update_xera_api_partner_v2(
    p_partner_id uuid,
    p_actor_id uuid,
    p_patch jsonb
)
returns setof public.xera_api_partners
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_partner public.xera_api_partners%rowtype;
    v_allowed_scopes text[];
    v_requested_data_fields text[];
    v_changed_fields text[];
    v_consent_configuration_changed boolean := false;
begin
    if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
        raise exception 'No partner fields to update' using errcode = '22023';
    end if;

    if p_patch ? 'allowed_scopes' then
        select array_agg(scope_value order by scope_value) into v_allowed_scopes
        from jsonb_array_elements_text(p_patch->'allowed_scopes') as scope_values(scope_value);
        if exists (
            select 1 from public.xera_partner_api_keys k
            where k.partner_id = p_partner_id and k.revoked_at is null
              and not (k.scopes <@ v_allowed_scopes)
        ) then
            raise exception 'Revoke or narrow active keys before removing their scopes'
                using errcode = '23514';
        end if;
    end if;

    if p_patch ? 'requested_data_fields' then
        select array_agg(field_value order by field_value) into v_requested_data_fields
        from jsonb_array_elements_text(p_patch->'requested_data_fields') as field_values(field_value);
    end if;

    select * into v_partner from public.xera_api_partners where id = p_partner_id;
    if not found or v_partner.status = 'terminated' then return; end if;
    v_consent_configuration_changed :=
        (p_patch ? 'name' and p_patch->>'name' is distinct from v_partner.name)
        or (p_patch ? 'website_url' and nullif(trim(p_patch->>'website_url'), '') is distinct from v_partner.website_url)
        or (p_patch ? 'privacy_policy_url' and nullif(trim(p_patch->>'privacy_policy_url'), '') is distinct from v_partner.privacy_policy_url)
        or (p_patch ? 'sharing_purpose' and nullif(trim(p_patch->>'sharing_purpose'), '') is distinct from v_partner.sharing_purpose)
        or (p_patch ? 'requested_data_fields' and v_requested_data_fields is distinct from v_partner.requested_data_fields);
    if v_consent_configuration_changed
        and coalesce(nullif(trim(p_patch->>'consent_version'), ''), v_partner.consent_version) = v_partner.consent_version then
        raise exception 'Changing partner identity or consent details requires a new consent_version'
            using errcode = '22023';
    end if;

    update public.xera_api_partners set
        name = case when p_patch ? 'name' then p_patch->>'name' else name end,
        contact_email = case when p_patch ? 'contact_email' then nullif(trim(p_patch->>'contact_email'), '') else contact_email end,
        description = case when p_patch ? 'description' then nullif(trim(p_patch->>'description'), '') else description end,
        website_url = case when p_patch ? 'website_url' then nullif(trim(p_patch->>'website_url'), '') else website_url end,
        logo_url = case when p_patch ? 'logo_url' then nullif(trim(p_patch->>'logo_url'), '') else logo_url end,
        privacy_policy_url = case when p_patch ? 'privacy_policy_url' then nullif(trim(p_patch->>'privacy_policy_url'), '') else privacy_policy_url end,
        sharing_purpose = case when p_patch ? 'sharing_purpose' then nullif(trim(p_patch->>'sharing_purpose'), '') else sharing_purpose end,
        status = case when p_patch ? 'status' then p_patch->>'status' else status end,
        allowed_scopes = case when p_patch ? 'allowed_scopes' then v_allowed_scopes else allowed_scopes end,
        requested_data_fields = case when p_patch ? 'requested_data_fields' then v_requested_data_fields else requested_data_fields end,
        consent_version = case when p_patch ? 'consent_version' then p_patch->>'consent_version' else consent_version end,
        creator_submission_enabled = case when p_patch ? 'creator_submission_enabled' then (p_patch->>'creator_submission_enabled')::boolean else creator_submission_enabled end,
        default_rate_limit_per_minute = case when p_patch ? 'default_rate_limit_per_minute' then (p_patch->>'default_rate_limit_per_minute')::integer else default_rate_limit_per_minute end,
        max_rate_limit_per_minute = case when p_patch ? 'max_rate_limit_per_minute' then (p_patch->>'max_rate_limit_per_minute')::integer else max_rate_limit_per_minute end,
        updated_by = p_actor_id,
        updated_at = now()
    where id = p_partner_id and status <> 'terminated'
    returning * into v_partner;
    if not found then return; end if;

    select array_agg(patch_key order by patch_key) into v_changed_fields
    from jsonb_object_keys(p_patch) as patch_keys(patch_key);
    insert into public.xera_partner_api_audit_logs (actor_id, action, metadata)
    values (p_actor_id, 'partner_updated', jsonb_build_object(
        'partner_id', v_partner.id,
        'integration_slug', v_partner.integration_slug,
        'changed_fields', to_jsonb(coalesce(v_changed_fields, array[]::text[])),
        'status', v_partner.status
    ));
    return next v_partner;
end;
$$;

create or replace function public.submit_xera_partner_project_v2(
    p_project_id uuid,
    p_user_id uuid,
    p_integration_slug text,
    p_note text,
    p_shared_fields text[],
    p_consent_version text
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
    v_partner public.xera_api_partners%rowtype;
begin
    if p_project_id is null or p_user_id is null
        or p_integration_slug !~ '^[a-z0-9][a-z0-9-]{1,48}$'
        or char_length(coalesce(p_note, '')) > 2000
        or p_shared_fields is null
        or not ('project_core' = any(p_shared_fields))
        or p_shared_fields <@ array[
            'project_core', 'project_progress', 'project_media',
            'creator_profile', 'creator_message'
        ]::text[]
        or (nullif(trim(coalesce(p_note, '')), '') is not null
            and not ('creator_message' = any(p_shared_fields))) then
        raise exception 'Invalid partner consent' using errcode = '22023';
    end if;

    select * into v_partner from public.xera_api_partners
    where integration_slug = p_integration_slug for share;
    if not found or v_partner.status <> 'active'
        or not v_partner.creator_submission_enabled then
        raise exception 'Partner sharing is not active' using errcode = '55000';
    end if;
    if p_consent_version is distinct from v_partner.consent_version
        or not (p_shared_fields <@ v_partner.requested_data_fields) then
        raise exception 'Partner consent changed; refresh the sharing screen' using errcode = '22023';
    end if;

    select * into v_arc from public.arcs where id = p_project_id for share;
    if not found or v_arc.user_id <> p_user_id or v_arc.page_id is not null or v_arc.status = 'deleted' then
        raise exception 'Project is not eligible for partner submission' using errcode = '42501';
    end if;

    select * into v_existing from public.xera_partner_submissions
    where integration_slug = p_integration_slug and project_id = p_project_id for update;
    if found and v_existing.status not in ('rejected', 'changes_requested', 'withdrawn') then
        raise exception 'Project already has an active submission' using errcode = '23505';
    end if;

    if v_existing.id is null then
        insert into public.xera_partner_submissions (
            integration_slug, project_id, owner_user_id, status, creator_note,
            shared_fields, consent_version, consented_at, consented_by,
            submitted_at, created_at, updated_at
        ) values (
            p_integration_slug, p_project_id, p_user_id, 'submitted',
            case when 'creator_message' = any(p_shared_fields) then nullif(trim(p_note), '') else null end,
            p_shared_fields, p_consent_version, now(), p_user_id,
            now(), now(), now()
        ) returning * into v_submission;
    else
        update public.xera_partner_submissions set
            owner_user_id = p_user_id,
            status = 'submitted',
            creator_note = case when 'creator_message' = any(p_shared_fields) then nullif(trim(p_note), '') else null end,
            review_note = null,
            external_reference = null,
            shared_fields = p_shared_fields,
            consent_version = p_consent_version,
            consented_at = now(),
            consented_by = p_user_id,
            submitted_at = now(),
            reviewed_at = null,
            published_at = null,
            updated_at = now()
        where id = v_existing.id returning * into v_submission;
    end if;

    insert into public.xera_partner_submission_audit_logs (
        submission_id, actor_type, actor_id, integration_slug,
        previous_status, next_status, note
    ) values (
        v_submission.id, 'creator', p_user_id, p_integration_slug,
        v_existing.status, 'submitted', 'Consentement ' || p_consent_version
    );
    return next v_submission;
end;
$$;

create or replace function public.withdraw_xera_partner_submission_v2(
    p_project_id uuid,
    p_user_id uuid,
    p_integration_slug text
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
    select * into v_submission from public.xera_partner_submissions
    where integration_slug = p_integration_slug
      and project_id = p_project_id
      and owner_user_id = p_user_id
    for update;
    if not found then return; end if;
    if v_submission.status in ('withdrawal_requested', 'withdrawn') then
        return next v_submission;
        return;
    end if;

    update public.xera_partner_submissions set
        status = 'withdrawal_requested',
        updated_at = now()
    where id = v_submission.id
    returning * into v_updated;

    insert into public.xera_partner_submission_audit_logs (
        submission_id, actor_type, actor_id, integration_slug,
        previous_status, next_status, note
    ) values (
        v_updated.id, 'creator', p_user_id, p_integration_slug,
        v_submission.status, 'withdrawal_requested', 'Le créateur demande le retrait des données partagées.'
    );
    return next v_updated;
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
    v_partner public.xera_api_partners%rowtype;
    v_key public.xera_partner_api_keys%rowtype;
    v_allowed boolean := false;
begin
    if p_submission_id is null or p_api_key_id is null
        or p_integration_slug !~ '^[a-z0-9][a-z0-9-]{1,48}$'
        or p_next_status not in ('under_review', 'approved', 'changes_requested', 'rejected', 'published', 'withdrawn')
        or char_length(coalesce(p_review_note, '')) > 2000
        or char_length(coalesce(p_external_reference, '')) > 255 then
        raise exception 'Invalid partner review' using errcode = '22023';
    end if;

    select * into v_partner from public.xera_api_partners
    where integration_slug = p_integration_slug for share;
    if not found or v_partner.status <> 'active' then return; end if;
    select * into v_key from public.xera_partner_api_keys
    where id = p_api_key_id and partner_id = v_partner.id
      and integration_slug = p_integration_slug and environment = 'live'
      and revoked_at is null and (expires_at is null or expires_at > now())
      and 'submissions:review' = any(scopes)
    for share;
    if not found then return; end if;

    select * into v_current from public.xera_partner_submissions
    where id = p_submission_id and integration_slug = p_integration_slug for update;
    if not found then return; end if;
    if v_current.status <> 'withdrawal_requested'
        and v_current.consent_version is distinct from v_partner.consent_version then
        return;
    end if;

    v_allowed := case v_current.status
        when 'submitted' then p_next_status in ('under_review', 'approved', 'changes_requested', 'rejected')
        when 'under_review' then p_next_status in ('approved', 'changes_requested', 'rejected')
        when 'changes_requested' then p_next_status in ('under_review', 'approved', 'rejected')
        when 'approved' then p_next_status = 'published'
        when 'withdrawal_requested' then p_next_status = 'withdrawn'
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
        published_at = case when p_next_status = 'published' then now() else published_at end,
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

revoke all on function public.create_xera_api_partner_v2(text, text, text, text, text, text, text, text, text, text[], text[], text, boolean, integer, integer, uuid)
    from public, anon, authenticated;
revoke all on function public.update_xera_api_partner_v2(uuid, uuid, jsonb)
    from public, anon, authenticated;
revoke all on function public.submit_xera_partner_project_v2(uuid, uuid, text, text, text[], text)
    from public, anon, authenticated;
revoke all on function public.withdraw_xera_partner_submission_v2(uuid, uuid, text)
    from public, anon, authenticated;
revoke all on function public.review_xera_partner_submission(uuid, uuid, text, text, text, text)
    from public, anon, authenticated;

grant execute on function public.create_xera_api_partner_v2(text, text, text, text, text, text, text, text, text, text[], text[], text, boolean, integer, integer, uuid)
    to service_role;
grant execute on function public.update_xera_api_partner_v2(uuid, uuid, jsonb)
    to service_role;
grant execute on function public.submit_xera_partner_project_v2(uuid, uuid, text, text, text[], text)
    to service_role;
grant execute on function public.withdraw_xera_partner_submission_v2(uuid, uuid, text)
    to service_role;
grant execute on function public.review_xera_partner_submission(uuid, uuid, text, text, text, text)
    to service_role;
