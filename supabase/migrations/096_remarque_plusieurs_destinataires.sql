-- 096 — Une remarque de compte rendu adressée à plusieurs destinataires.
--
-- Demande de l'agence (2026-12-18) : une remarque peut viser plusieurs
-- entreprises (lots) ou membres de l'équipe (BE…). Elle reste UNE remarque
-- (même numéro, même statut, même échéance) et s'affiche sous chacun de ses
-- destinataires, à l'écran comme dans le PDF.
--
-- Le destinataire principal reste `lot_id` / `interlocuteur_id` : il décide
-- de la partie (VI ou VII) où la remarque est rangée. Les autres sont ici,
-- `[{ "cle": "lot:<id>" | "interlo:<id>", "libelle": "…" }]` — le libellé
-- recopié sert de nom si le lot ou la personne est supprimé depuis (comme
-- `copie_destinataire`). Logique dans `remarquesLogique.js`.
--
-- Table existante : ni droits d'API ni règles à ajouter (celles de 050, 052
-- et 060 couvrent la colonne ; le verrou des CR émis, 037, aussi). Rejouable.

alter table public.cr_remarques
  add column if not exists autres_destinataires jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';
