-- Collaboration on ARCs is public for accepted members, but private for
-- pending/declined requests. Writes are limited to the project owner and
-- the requesting collaborator.
ALTER TABLE public.arc_collaborations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.arc_collaborations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.arc_collaborations TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.arc_collaborations TO authenticated;

-- Replace older permissive collaboration policies while preserving the
-- separately managed super-admin policy.
DO $$
DECLARE
    policy_row record;
BEGIN
    FOR policy_row IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'arc_collaborations'
          AND policyname <> 'xera1_super_admin_all'
    LOOP
        EXECUTE format('DROP POLICY %I ON public.arc_collaborations', policy_row.policyname);
    END LOOP;
END
$$;

CREATE POLICY arc_collaborations_read_visible
    ON public.arc_collaborations
    FOR SELECT TO anon, authenticated
    USING (
        status = 'accepted'
        OR owner_id = auth.uid()
        OR collaborator_id = auth.uid()
    );

CREATE POLICY arc_collaborations_request_self
    ON public.arc_collaborations
    FOR INSERT TO authenticated
    WITH CHECK (
        collaborator_id = auth.uid()
        AND owner_id <> auth.uid()
        AND status = 'pending'
        AND EXISTS (
            SELECT 1
            FROM public.arcs AS a
            WHERE a.id = arc_collaborations.arc_id
              AND a.user_id = arc_collaborations.owner_id
        )
    );

CREATE POLICY arc_collaborations_owner_decide
    ON public.arc_collaborations
    FOR UPDATE TO authenticated
    USING (owner_id = auth.uid() AND status = 'pending')
    WITH CHECK (owner_id = auth.uid() AND status IN ('accepted', 'declined'));

CREATE POLICY arc_collaborations_member_leave_or_retry
    ON public.arc_collaborations
    FOR UPDATE TO authenticated
    USING (
        collaborator_id = auth.uid()
        AND status IN ('accepted', 'pending', 'declined', 'left')
    )
    WITH CHECK (
        collaborator_id = auth.uid()
        AND status IN ('pending', 'left')
    );

CREATE OR REPLACE FUNCTION public.xera_guard_arc_collaboration_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    actor_id uuid := auth.uid();
BEGIN
    IF coalesce(auth.role(), '') = 'service_role'
       OR public.rize_is_super_admin() THEN
        RETURN NEW;
    END IF;

    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.arc_id IS DISTINCT FROM OLD.arc_id
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.collaborator_id IS DISTINCT FROM OLD.collaborator_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Collaboration identity fields cannot be changed'
            USING ERRCODE = '42501';
    END IF;

    IF actor_id = OLD.owner_id
       AND OLD.status = 'pending'
       AND NEW.status IN ('accepted', 'declined') THEN
        RETURN NEW;
    END IF;

    IF actor_id = OLD.collaborator_id
       AND (
           (OLD.status = 'accepted' AND NEW.status = 'left')
           OR (OLD.status = 'pending' AND NEW.status = 'pending')
           OR (OLD.status IN ('declined', 'left') AND NEW.status = 'pending')
       ) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Invalid collaboration status transition'
        USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.xera_guard_arc_collaboration_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS xera_guard_arc_collaboration_update
    ON public.arc_collaborations;
CREATE TRIGGER xera_guard_arc_collaboration_update
    BEFORE UPDATE ON public.arc_collaborations
    FOR EACH ROW
    EXECUTE FUNCTION public.xera_guard_arc_collaboration_update();

CREATE OR REPLACE FUNCTION public.xera_can_contribute_to_arc(
    p_arc_id uuid,
    p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
    SELECT p_user_id = auth.uid()
       AND EXISTS (
            SELECT 1
            FROM public.arcs AS a
            WHERE a.id = p_arc_id
              AND (
                  a.user_id = p_user_id
                  OR EXISTS (
                      SELECT 1
                      FROM public.arc_collaborations AS c
                      WHERE c.arc_id = a.id
                        AND c.collaborator_id = p_user_id
                        AND c.status = 'accepted'
                  )
              )
       );
$$;

REVOKE ALL ON FUNCTION public.xera_can_contribute_to_arc(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera_can_contribute_to_arc(uuid, uuid) TO authenticated;

CREATE POLICY content_arc_collaborator_read
    ON public.content
    FOR SELECT TO authenticated
    USING (
        arc_id IS NOT NULL
        AND is_deleted IS NOT TRUE
        AND public.xera_can_contribute_to_arc(arc_id, auth.uid())
    );

-- Existing content policies remain authoritative for normal author checks;
-- this restrictive rule additionally requires membership for ARC proofs.
DROP POLICY IF EXISTS content_arc_contributor_insert
    ON public.content;
CREATE POLICY content_arc_contributor_insert
    ON public.content
    AS RESTRICTIVE
    FOR INSERT TO authenticated
    WITH CHECK (
        arc_id IS NULL
        OR public.xera_can_contribute_to_arc(arc_id, auth.uid())
    );

NOTIFY pgrst, 'reload schema';
