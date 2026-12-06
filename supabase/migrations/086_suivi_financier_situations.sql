-- Migration 086 : suivi financier du chantier — situations de travaux,
-- garantie, TVA par lot, sous-traitants, DGD ; suivi de fin de chantier (OPR).
-- Conception : docs/superpowers/specs/2026-12-06-suivi-financier-situations-design.md
--
-- Rejouable. Les nouvelles tables reçoivent leurs droits d'API (Supabase ne
-- les donne plus d'office) et les règles « agence seule » + écriture des
-- collaborateurs (comme la 061 / la 077).

-- ─── Marché d'un lot : TVA, garantie, DGD ─────────────────────────────────
alter table lot_entreprises add column if not exists taux_tva        numeric(6,4);
alter table lot_entreprises add column if not exists garantie        text not null default 'retenue';
alter table lot_entreprises add column if not exists retenue_pct     numeric(5,2) not null default 5;
alter table lot_entreprises add column if not exists dgd_montant_ht  numeric(14,2);
alter table lot_entreprises add column if not exists dgd_recu_le     date;
alter table lot_entreprises add column if not exists dgd_transmis_le date;

alter table lot_entreprises drop constraint if exists lot_entreprises_garantie_check;
alter table lot_entreprises add constraint lot_entreprises_garantie_check
  check (garantie in ('retenue', 'caution', 'aucune'));
alter table lot_entreprises drop constraint if exists lot_entreprises_taux_tva_check;
alter table lot_entreprises add constraint lot_entreprises_taux_tva_check
  check (taux_tva is null or (taux_tva >= 1 and taux_tva < 2));

-- ─── Travaux supplémentaires : avenant, date du devis, commentaire ────────
alter table lignes_financieres add column if not exists numero_avenant text;
alter table lignes_financieres add column if not exists date_devis     date;
alter table lignes_financieres add column if not exists commentaire    text;

-- ─── Situations de travaux ────────────────────────────────────────────────
-- Une situation = une colonne du tableau, ajoutée quand elle arrive.
create table if not exists situations (
  id          uuid primary key default gen_random_uuid(),
  affaire_id  uuid not null references affaires(id) on delete cascade,
  numero      integer not null check (numero > 0),
  date        date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (affaire_id, numero)
);

-- Une case : le montant HT d'une situation pour un lot.
create table if not exists situations_lots (
  id            uuid primary key default gen_random_uuid(),
  affaire_id    uuid not null references affaires(id) on delete cascade,
  situation_id  uuid not null references situations(id) on delete cascade,
  lot_id        uuid not null references lots(id) on delete cascade,
  montant_ht    numeric(14,2) not null default 0,
  -- La retenue n'a pas été prélevée sur cette situation (cas réel du tableau
  -- de l'agence), même si le lot est en « retenue de garantie »
  sans_retenue  boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (situation_id, lot_id)
);

-- ─── Sous-traitants d'un lot ──────────────────────────────────────────────
create table if not exists sous_traitants (
  id                 uuid primary key default gen_random_uuid(),
  affaire_id         uuid not null references affaires(id) on delete cascade,
  lot_id             uuid not null references lots(id) on delete cascade,
  -- Fiche du carnet, si elle y est ; le nom est gardé à part (historique,
  -- fiche supprimée, sous-traitant noté sans fiche)
  entreprise_id      uuid references entreprises(id) on delete set null,
  nom                text not null check (length(trim(nom)) > 0),
  montant_ht         numeric(14,2),
  facture_cumule_ht  numeric(14,2),
  prestations        text,
  paiement_direct    boolean not null default false,
  ordre              integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ─── Fin de chantier d'un lot (module OPR) ────────────────────────────────
-- Les dates que les PV de l'OPR connaissent déjà s'affichent sans être
-- recopiées ici ; une date saisie ici l'emporte.
create table if not exists fin_chantier_lots (
  id                              uuid primary key default gen_random_uuid(),
  affaire_id                      uuid not null references affaires(id) on delete cascade,
  lot_id                          uuid not null references lots(id) on delete cascade,
  reception_date                  date,
  reception_reserves              text check (reception_reserves in ('avec', 'sans')),
  reception_signature_entreprise  date,
  reception_envoi_pv              date,
  reception_retour_pv             date,
  reception_diffusion             date,
  levee_date                      date,
  levee_signature_entreprise      date,
  levee_envoi_pv                  date,
  levee_retour_pv                 date,
  levee_diffusion                 date,
  doe_remis_le                    date,
  doe_support                     text,
  doe_diffusion_moa               date,
  observations                    text,
  created_at                      timestamptz not null default now(),
  updated_at                      timestamptz not null default now(),
  unique (lot_id)
);

create index if not exists situations_affaire       on situations(affaire_id, numero);
create index if not exists situations_lots_affaire  on situations_lots(affaire_id);
create index if not exists sous_traitants_lot       on sous_traitants(lot_id, ordre);
create index if not exists fin_chantier_lots_affaire on fin_chantier_lots(affaire_id);

grant select, insert, update, delete on public.situations        to authenticated;
grant select, insert, update, delete on public.situations        to service_role;
grant select, insert, update, delete on public.situations_lots   to authenticated;
grant select, insert, update, delete on public.situations_lots   to service_role;
grant select, insert, update, delete on public.sous_traitants    to authenticated;
grant select, insert, update, delete on public.sous_traitants    to service_role;
grant select, insert, update, delete on public.fin_chantier_lots to authenticated;
grant select, insert, update, delete on public.fin_chantier_lots to service_role;

do $$
declare t text;
begin
  foreach t in array array['situations', 'situations_lots', 'sous_traitants', 'fin_chantier_lots'] loop
    execute format('drop trigger if exists %I on %I', t || '_updated_at', t);
    execute format('create trigger %I before update on %I for each row execute function update_updated_at()', t || '_updated_at', t);

    -- Finances et OPR : agence seule
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "Agence" on %I', t);
    execute format('create policy "Agence" on %I for all to authenticated using (public.est_agence()) with check (public.est_agence())', t);
    execute format('drop policy if exists "Collaborateurs : ajout" on %I', t);
    execute format('drop policy if exists "Collaborateurs : modification" on %I', t);
    execute format('drop policy if exists "Collaborateurs : suppression" on %I', t);
    execute format('create policy "Collaborateurs : ajout" on %I as restrictive for insert to authenticated with check (not public.est_agence() or public.peut_modifier_affaire(affaire_id))', t);
    execute format('create policy "Collaborateurs : modification" on %I as restrictive for update to authenticated using (not public.est_agence() or public.peut_modifier_affaire(affaire_id)) with check (not public.est_agence() or public.peut_modifier_affaire(affaire_id))', t);
    execute format('create policy "Collaborateurs : suppression" on %I as restrictive for delete to authenticated using (not public.est_agence() or public.peut_modifier_affaire(affaire_id))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
