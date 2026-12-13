-- Keep the production review guard explicit without an unused composite variable.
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
    perform 1 from public.xera_partner_api_keys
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
