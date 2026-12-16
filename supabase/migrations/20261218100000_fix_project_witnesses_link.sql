-- URGENT : répare « Could not embed because more than one relationship was
-- found for 'arcs' and 'users' » (fil, projets, publication d'une preuve).
--
-- La clé (arc_id, user_id) de project_witnesses faisait passer cette table pour
-- un second lien entre les projets et les membres. Avec une clé simple, l'API
-- ne voit plus que le propriétaire du projet. Aucun témoin n'est perdu.
--
-- Peut être relancée sans risque.

BEGIN;

ALTER TABLE public.project_witnesses ADD COLUMN IF NOT EXISTS id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS project_witnesses_arc_id_user_id_key ON public.project_witnesses (arc_id, user_id);
ALTER TABLE public.project_witnesses DROP CONSTRAINT IF EXISTS project_witnesses_pkey;
ALTER TABLE public.project_witnesses ADD CONSTRAINT project_witnesses_pkey PRIMARY KEY (id);

COMMIT;

-- L'API relit tout de suite la structure de la base.
NOTIFY pgrst, 'reload schema';
