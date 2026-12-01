-- Keep location fields outside the broadly queried users table so an unshared
-- city/province cannot leak through generic profile SELECT * requests.
CREATE TABLE IF NOT EXISTS public.profile_locations (
    user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    city text,
    province text,
    visible boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT profile_locations_city_length_check CHECK (city IS NULL OR char_length(city) <= 80),
    CONSTRAINT profile_locations_province_length_check CHECK (province IS NULL OR char_length(province) <= 80),
    CONSTRAINT profile_locations_visible_requires_value_check CHECK (
        NOT visible OR NULLIF(btrim(city), '') IS NOT NULL OR NULLIF(btrim(province), '') IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS profile_locations_visible_region_idx
    ON public.profile_locations (province, city)
    WHERE visible IS TRUE;

ALTER TABLE public.profile_locations ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profile_locations TO anon, authenticated;

DROP POLICY IF EXISTS profile_locations_read_visible_or_self ON public.profile_locations;
CREATE POLICY profile_locations_read_visible_or_self
    ON public.profile_locations FOR SELECT TO anon, authenticated
    USING (visible IS TRUE OR auth.uid() = user_id);

DROP POLICY IF EXISTS profile_locations_insert_self ON public.profile_locations;
CREATE POLICY profile_locations_insert_self
    ON public.profile_locations FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS profile_locations_update_self ON public.profile_locations;
CREATE POLICY profile_locations_update_self
    ON public.profile_locations FOR UPDATE TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS profile_locations_delete_self ON public.profile_locations;
CREATE POLICY profile_locations_delete_self
    ON public.profile_locations FOR DELETE TO authenticated
    USING (auth.uid() = user_id);
