ALTER TABLE public.profile_locations
    ADD COLUMN IF NOT EXISTS country text;

ALTER TABLE public.profile_locations
    DROP CONSTRAINT IF EXISTS profile_locations_visible_requires_value_check;

ALTER TABLE public.profile_locations
    ADD CONSTRAINT profile_locations_visible_requires_value_check CHECK (
        NOT visible
        OR NULLIF(btrim(city), '') IS NOT NULL
        OR NULLIF(btrim(province), '') IS NOT NULL
        OR NULLIF(btrim(country), '') IS NOT NULL
    );

ALTER TABLE public.profile_locations
    DROP CONSTRAINT IF EXISTS profile_locations_country_length_check;

ALTER TABLE public.profile_locations
    ADD CONSTRAINT profile_locations_country_length_check
    CHECK (country IS NULL OR char_length(country) <= 80);

CREATE INDEX IF NOT EXISTS profile_locations_visible_country_region_idx
    ON public.profile_locations (country, province, city)
    WHERE visible IS TRUE;
