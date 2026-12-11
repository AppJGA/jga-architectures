-- 089 — Une ligne du suivi financier du chantier peut être laissée hors du calcul.
--
-- Demande de l'agence (2026-12-11) : une entreprise remet parfois deux devis
-- au choix (deux versions d'un même travail, à des montants différents). Une
-- case à cocher devant chaque ligne dit lequel entre dans les totaux ; la
-- ligne décochée reste affichée, en gris, sans peser sur le lot, les
-- situations ni les exports.
--
-- Cochée par défaut : toutes les lignes existantes continuent de compter.
-- La règle se lit dans `ligneComptee` (tableauLogique.js) : refusée ou
-- décochée, une ligne ne compte pas.
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table public.lignes_financieres
  add column if not exists comptee boolean not null default true;
