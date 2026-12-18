-- 094 — Avance versée à l'entreprise d'un lot.
--
-- Demande de l'agence (2026-12-18) : certaines entreprises demandent une
-- avance pour commander leur matériel. Une colonne « Avance » se place avant
-- la situation n°01 dans l'onglet Situations du suivi financier du chantier.
-- Elle compte dans le cumul facturé (donc dans le % facturé et le reste à
-- facturer), sans retenue de garantie (`suiviSituations`, situationsLogique.js).
--
-- Un montant par lot, rangé avec le marché (`lot_entreprises`, comme le DGD de
-- la 086). Table existante : ni droits d'API ni règles à ajouter (celles de
-- 050 et 060 couvrent la colonne). Rejouable.

alter table public.lot_entreprises
  add column if not exists avance_ht numeric(14,2);

notify pgrst, 'reload schema';
