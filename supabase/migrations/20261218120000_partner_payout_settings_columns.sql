-- Compte de retrait Mobile Money des partenaires.
-- La table a été créée hors migrations et il lui manque des colonnes
-- utilisées par /api/partners/payout-settings (erreur :
-- "Could not find the 'provider' column of 'partner_payout_settings'").
-- Migration idempotente : n'efface aucune donnée existante.

create table if not exists public.partner_payout_settings (
    id uuid primary key default gen_random_uuid(),
    partner_id uuid not null,
    created_at timestamptz not null default now()
);

alter table public.partner_payout_settings
    add column if not exists provider text,
    add column if not exists account_name text,
    add column if not exists wallet_number text,
    add column if not exists status text not null default 'active',
    add column if not exists created_at timestamptz not null default now(),
    add column if not exists updated_at timestamptz not null default now();

-- L'upsert du serveur utilise onConflict: "partner_id" : il faut une
-- contrainte ou un index unique sur cette seule colonne.
do $$
begin
    if not exists (
        select 1
        from pg_index i
        join pg_attribute a
          on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = 'public.partner_payout_settings'::regclass
          and i.indisunique
          and i.indnkeyatts = 1
          and i.indpred is null
          and a.attname = 'partner_id'
    ) then
        create unique index partner_payout_settings_partner_id_key
            on public.partner_payout_settings (partner_id);
    end if;
end $$;

-- Numéros de portefeuille : accès réservé au serveur (service role).
alter table public.partner_payout_settings enable row level security;

-- Recharge le cache de schéma de PostgREST pour que l'API voie les colonnes.
notify pgrst, 'reload schema';
