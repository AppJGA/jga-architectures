-- 087 — Le marché appartient au lot, pas à l'entreprise retenue.
--
-- Demande de l'agence (2026-12-11) : TVA, garantie financière, montant,
-- date de notification se règlent pour chaque lot, avant même qu'une
-- entreprise soit retenue, et restent en place quand elle change.
--
-- Le marché reste rangé dans `lot_entreprises` (une ligne par lot,
-- `unique(lot_id, affaire_id)`) : suivi financier, situations, DGD et exports
-- le lisent déjà là. Seule l'entreprise devient facultative.
--
-- Les lectures qui bâtissent une feuille de présence (CR, OPR) écartent les
-- lignes sans entreprise ; la suppression d'une organisation du carnet ne
-- supprime plus la ligne, elle en retire l'entreprise (le marché reste).
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table public.lot_entreprises alter column entreprise_id drop not null;
