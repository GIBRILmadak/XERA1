-- FindInRDC's API contract is still pending joint validation. Register it in
-- the dashboard as pending, and require explicit activation before accepting
-- new creator submissions.
insert into public.xera_api_partners (name, integration_slug, status)
values ('FindInRDC', 'findinrdc', 'pending')
on conflict (integration_slug) do nothing;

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
    v_partner public.xera_api_partners%rowtype;
begin
    if p_project_id is null or p_user_id is null or char_length(coalesce(p_note, '')) > 2000 then
        raise exception 'Invalid partner submission' using errcode = '22023';
    end if;

    select * into v_partner
    from public.xera_api_partners
    where integration_slug = 'findinrdc'
    for share;
    if not found or v_partner.status <> 'active' then
        raise exception 'FindInRDC integration is not active' using errcode = '55000';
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
