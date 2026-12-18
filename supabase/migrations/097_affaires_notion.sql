-- 097 — Affaire du portail rattachée à sa fiche Notion.
--
-- Demande de l'agence (2026-12-18) : la gestion d'agence liste toutes les
-- affaires de la base Notion « Atelier ETUDE & CHANTIER », même celles qui
-- n'ont pas encore d'affaire dans le portail ; une affaire créée dans le
-- portail se rattache à sa fiche (ou en crée une) au lieu de faire doublon.
--
-- `affaires.notion_page_id` : la page Notion de l'affaire. Nulle, l'affaire se
-- reconnaît à sa fiche par les 4 chiffres de son numéro (règle des
-- échéances). Une fiche ne se rattache qu'à une affaire. Aucune table créée :
-- pas de droits d'API à donner. Rejouable.

alter table public.affaires add column if not exists notion_page_id text;

create unique index if not exists affaires_notion_page_idx
  on public.affaires (notion_page_id) where notion_page_id is not null;

notify pgrst, 'reload schema';
