-- 090 — Marge admissible des plus-values d'un chantier.
--
-- Demande de l'agence (2026-12-15) : dans un marché public, les travaux
-- supplémentaires d'une entreprise ne peuvent dépasser 15 % de son marché
-- sans passer en commission de préfecture. La marge se règle par affaire,
-- dans le suivi financier du chantier ; le pourcentage d'un lot qui la
-- dépasse s'affiche en orange, avec la mention « À faire passer en
-- commission de préfecture » à l'écran et dans le PDF.
--
-- 15 % par défaut (toutes les affaires existantes le reçoivent) ; vide = pas
-- de limite (marché privé). La règle se lit dans `margeLogique.js`.
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table public.affaires
  add column if not exists marge_plus_values_pct numeric(5,2) default 15;

alter table public.affaires drop constraint if exists affaires_marge_plus_values_pct_check;
alter table public.affaires add constraint affaires_marge_plus_values_pct_check
  check (marge_plus_values_pct is null or (marge_plus_values_pct > 0 and marge_plus_values_pct <= 100));
