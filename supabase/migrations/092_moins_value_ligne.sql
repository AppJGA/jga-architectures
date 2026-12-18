-- 092 — Un même devis peut porter une plus-value et une moins-value.
--
-- Demande de l'agence (2026-12-18) : le suivi financier du chantier sépare,
-- pour chaque catégorie (aléas, adaptations MOE, demandes MO), les
-- plus-values et les moins-values en deux colonnes ; un devis d'entreprise
-- mêle souvent les deux (ouvrage ajouté, ouvrage retiré).
--
-- `montant_ht` reste le montant NET de la ligne : totaux, situations, FTM et
-- exports le lisent sans changer. `moins_value_ht` (positif) garde la part
-- retirée quand la ligne a les deux ; la plus-value se déduit :
-- montant_ht + moins_value_ht. Vide : le signe de `montant_ht` dit de quel
-- côté est la ligne, comme avant (`partsLigne`, tableauLogique.js).
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table public.lignes_financieres
  add column if not exists moins_value_ht numeric(12,2);

alter table public.lignes_financieres
  drop constraint if exists lignes_financieres_moins_value_positive;
alter table public.lignes_financieres
  add constraint lignes_financieres_moins_value_positive
  check (moins_value_ht is null or moins_value_ht > 0);

notify pgrst, 'reload schema';
