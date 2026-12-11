-- 088 — Le PDF du devis d'une ligne du suivi financier du chantier.
--
-- Demande de l'agence (2026-12-11) : charger le devis de l'entreprise sur sa
-- ligne (travail supplémentaire, avenant) et le consulter depuis le suivi
-- financier. Un fichier par ligne, rangé dans le stockage privé `devis`
-- sous `<affaire>/devis/<ligne>/<fichier>.pdf` : le premier dossier est
-- l'affaire, comme partout (règles par affaire de la 060).
--
-- Finances : **agence seule** (un intervenant extérieur ne lit jamais un
-- devis, même d'une affaire où il est invité).
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

-- ─── Lien de la ligne vers son fichier ──────────────────────────────────────
alter table public.lignes_financieres add column if not exists devis_chemin text;
alter table public.lignes_financieres add column if not exists devis_nom    text;

-- ─── Stockage privé `devis` ─────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('devis', 'devis', false, 26214400, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Agence devis" on storage.objects;
create policy "Agence devis" on storage.objects
  for all to authenticated
  using (bucket_id = 'devis' and public.est_agence())
  with check (bucket_id = 'devis' and public.est_agence());

-- Règles restrictives de la migration 060 (rejouées par la 077), avec `devis`
-- dans la liste des espaces rangés par affaire : la liste est complète,
-- toute future migration qui ajoute un stockage la répète en entier.
do $$
declare
  condition text := 'bucket_id not in (''cr-photos'', ''cr-plans'', ''cr-archives'', ''audio-temporaire'', ''edl'', ''devis'')'
    || ' or not public.est_agence() or public.peut_modifier_affaire(public.affaire_du_chemin(name))';
begin
  execute 'drop policy if exists "Collaborateurs : dépôt" on storage.objects';
  execute 'drop policy if exists "Collaborateurs : modification" on storage.objects';
  execute 'drop policy if exists "Collaborateurs : suppression" on storage.objects';
  execute format('create policy "Collaborateurs : dépôt" on storage.objects as restrictive for insert to authenticated with check (%s)', condition);
  execute format('create policy "Collaborateurs : modification" on storage.objects as restrictive for update to authenticated using (%s) with check (%s)', condition, condition);
  execute format('create policy "Collaborateurs : suppression" on storage.objects as restrictive for delete to authenticated using (%s)', condition);
end $$;

-- ─── Fichiers inutilisés : fonction de la 081 + le stockage `devis` ─────────
create or replace function fichiers_orphelins()
returns table (bucket text, chemin text, taille bigint)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name, coalesce((o.metadata->>'size')::bigint, 0)
  from storage.objects o
  where o.created_at < now() - interval '1 hour'
    and (
      (o.bucket_id = 'cr-photos'
        and not exists (select 1 from public.cr_photos p where p.chemin = o.name or p.chemin_miniature = o.name)
        and not exists (select 1 from public.opr_photos p where p.chemin = o.name or p.chemin_miniature = o.name))
      or
      (o.bucket_id = 'cr-plans' and not exists (
        select 1 from public.affaire_plan_versions v where v.chemin = o.name or v.chemin_apercu = o.name))
      or
      (o.bucket_id = 'cr-archives'
        and not exists (select 1 from public.cr_archives a where a.chemin = o.name)
        and not exists (select 1 from public.opr_archives a where a.chemin = o.name)
        and not exists (select 1 from public.opr_pv v where v.chemin = o.name))
      or
      (o.bucket_id = 'affaires-photos' and not exists (
        select 1 from public.affaires a
        where split_part(split_part(a.photo_url, '/affaires-photos/', 2), '?', 1) = o.name))
      or
      (o.bucket_id = 'edl'
        and not exists (
          select 1 from public.edl_niveaux n
          where n.chemin = o.name or n.chemin_apercu = o.name or n.chemin_source = o.name
             or n.chemin_vecteurs = o.name)
        and not exists (
          select 1 from public.edl_photos p
          where p.chemin = o.name or p.chemin_miniature = o.name))
      or
      (o.bucket_id = 'devis' and not exists (
        select 1 from public.lignes_financieres l where l.devis_chemin = o.name))
    )
  order by o.bucket_id, o.name
$$;

revoke all on function fichiers_orphelins() from public, anon;
grant execute on function fichiers_orphelins() to authenticated;
