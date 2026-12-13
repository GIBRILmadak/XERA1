-- Separate a post's publishing identity from the user who manages it.
-- user_id remains the authenticated owner/manager; author_id is the public
-- identity that owns the post in feeds and publication history.

ALTER TABLE public.content
    ADD COLUMN author_type text,
    ADD COLUMN author_id uuid;

UPDATE public.content
SET author_type = CASE WHEN page_id IS NULL THEN 'USER' ELSE 'PAGE_PRO' END,
    author_id = CASE WHEN page_id IS NULL THEN user_id ELSE page_id END;

ALTER TABLE public.content
    ALTER COLUMN author_type SET DEFAULT 'USER',
    ALTER COLUMN author_type SET NOT NULL,
    ALTER COLUMN author_id SET NOT NULL,
    ADD CONSTRAINT content_author_type_check
        CHECK (author_type IN ('USER', 'PAGE_PRO')),
    ADD CONSTRAINT content_author_identity_check
        CHECK (
            (author_type = 'USER' AND page_id IS NULL AND author_id = user_id)
            OR
            (author_type = 'PAGE_PRO' AND page_id IS NOT NULL AND author_id = page_id)
        );

CREATE INDEX content_author_history_idx
    ON public.content (author_type, author_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.set_content_author_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
    IF NEW.page_id IS NULL THEN
        NEW.author_type := 'USER';
        NEW.author_id := NEW.user_id;
    ELSE
        NEW.author_type := 'PAGE_PRO';
        NEW.author_id := NEW.page_id;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS content_set_author_identity ON public.content;
CREATE TRIGGER content_set_author_identity
    BEFORE INSERT OR UPDATE OF user_id, page_id, author_type, author_id
    ON public.content
    FOR EACH ROW
    EXECUTE FUNCTION public.set_content_author_identity();
