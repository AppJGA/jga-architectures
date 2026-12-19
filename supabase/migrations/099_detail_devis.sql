-- 099 — Détail des plus et moins-values d'un devis.
--
-- Demande de l'agence (2026-12-19) : un devis (ou une fiche de travaux
-- modificatifs) se subdivise en postes, chacun avec son intitulé, son montant
-- et au besoin sa propre catégorie ; le total du devis se calcule.
--
-- `detail` : [{ "intitule": texte, "montant_ht": nombre signé,
--               "categorie": 'aleas' | 'adaptation_moe' | 'demande_mo' | null }]
-- Une catégorie nulle est celle du devis. Vide (null) : devis non détaillé,
-- comme avant. `montant_ht` et `moins_value_ht` restent écrits avec le détail :
-- tout ce qui additionne les lignes continue de les lire.
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table public.lignes_financieres add column if not exists detail jsonb;
alter table public.ftm                add column if not exists detail jsonb;

alter table public.lignes_financieres drop constraint if exists lignes_financieres_detail_liste;
alter table public.lignes_financieres add constraint lignes_financieres_detail_liste
  check (detail is null or jsonb_typeof(detail) = 'array');

alter table public.ftm drop constraint if exists ftm_detail_liste;
alter table public.ftm add constraint ftm_detail_liste
  check (detail is null or jsonb_typeof(detail) = 'array');

notify pgrst, 'reload schema';
