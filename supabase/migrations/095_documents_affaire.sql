-- 095 — Module « Documents » de l'affaire (ancien module « Plans »).
--
-- Demande de l'agence (2026-12-18) : ranger avec les plans tous les autres
-- documents d'une affaire (fiches produits, attestations, détails
-- d'entreprise…), dans des dossiers que les collaborateurs créent librement,
-- et les consulter en visite de chantier.
--
-- · `affaire_dossiers` : les dossiers. Un seul niveau, sauf dans « Plans » :
--   `dans_plans = true` désigne un sous-dossier de « Plans ». Le dossier
--   « Plans » lui-même n'est pas une ligne : il existe toujours, ne se
--   renomme ni ne se supprime.
-- · `affaire_plans.dossier_id` : le sous-dossier de « Plans » d'un plan
--   (nul = à la racine de « Plans »). Seuls les plans s'annotent.
-- · `affaire_documents` : les autres documents, gardés tels quels (tout
--   format) dans le stockage privé `documents`, sous
--   `<affaire>/documents/<uuid>-<nom>` (premier dossier = l'affaire, comme
--   partout). `dossier_id` nul = à la racine du module.
-- · Supprimer un dossier ne supprime aucun document : ils remontent d'un
--   niveau (`on delete set null`).
-- · Un plan ne sort pas de « Plans » et un document n'y entre pas
--   (déclencheurs `*_verifier_dossier`) : les pastilles des remarques ne
--   visent que des plans.
--
-- Droits : dossiers lus par les membres de l'affaire (un extérieur voit les
-- sous-dossiers des plans), documents **agence seule** ; écriture réservée à
-- ceux qui peuvent modifier l'affaire (règles restrictives de la 060).
-- Tables créées après le 2026-10-30 : droits d'API donnés ici. Rejouable.

-- ─── Dossiers ───────────────────────────────────────────────────────────────
create table if not exists public.affaire_dossiers (
  id          uuid primary key default gen_random_uuid(),
  affaire_id  uuid not null references public.affaires(id) on delete cascade,
  nom         text not null check (length(btrim(nom)) > 0),
  dans_plans  boolean not null default false,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists affaire_dossiers_affaire_idx on public.affaire_dossiers (affaire_id);

-- ─── Plans rangés dans un sous-dossier de « Plans » ─────────────────────────
alter table public.affaire_plans
  add column if not exists dossier_id uuid references public.affaire_dossiers(id) on delete set null;

-- ─── Documents ──────────────────────────────────────────────────────────────
create table if not exists public.affaire_documents (
  id           uuid primary key default gen_random_uuid(),
  affaire_id   uuid not null references public.affaires(id) on delete cascade,
  dossier_id   uuid references public.affaire_dossiers(id) on delete set null,
  nom          text not null check (length(btrim(nom)) > 0),
  chemin       text not null,
  nom_fichier  text not null,
  type_mime    text,
  taille       bigint not null default 0,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists affaire_documents_affaire_idx on public.affaire_documents (affaire_id);
create index if not exists affaire_documents_dossier_idx on public.affaire_documents (dossier_id);

-- ─── Un plan reste dans « Plans », un document en dehors ────────────────────
create or replace function public.document_verifier_dossier() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  dossier record;
  attendu boolean := tg_table_name = 'affaire_plans';
begin
  if new.dossier_id is null then return new; end if;
  select d.affaire_id, d.dans_plans into dossier from public.affaire_dossiers d where d.id = new.dossier_id;
  if not found or dossier.affaire_id <> new.affaire_id then
    raise exception 'Ce dossier n''appartient pas à l''affaire.' using errcode = 'P0001';
  end if;
  if dossier.dans_plans <> attendu then
    raise exception '%', case when attendu
      then 'Un plan ne se range que dans « Plans » : il reste annotable.'
      else 'Seuls les plans se rangent dans « Plans ».' end
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists affaire_plans_verifier_dossier on public.affaire_plans;
create trigger affaire_plans_verifier_dossier
  before insert or update of dossier_id on public.affaire_plans
  for each row execute function public.document_verifier_dossier();

drop trigger if exists affaire_documents_verifier_dossier on public.affaire_documents;
create trigger affaire_documents_verifier_dossier
  before insert or update of dossier_id on public.affaire_documents
  for each row execute function public.document_verifier_dossier();

-- Un dossier ne change pas de côté : ses documents se retrouveraient du
-- mauvais (un plan hors de « Plans »)
create or replace function public.dossier_cote_fige() returns trigger
language plpgsql as $$
begin
  if new.dans_plans <> old.dans_plans or new.affaire_id <> old.affaire_id then
    raise exception 'Un dossier ne change ni d''affaire ni de côté.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists affaire_dossiers_cote_fige on public.affaire_dossiers;
create trigger affaire_dossiers_cote_fige
  before update on public.affaire_dossiers
  for each row execute function public.dossier_cote_fige();

-- ─── Droits d'API (tables créées après le 2026-10-30) ───────────────────────
grant select, insert, update, delete on public.affaire_dossiers  to authenticated;
grant select, insert, update, delete on public.affaire_dossiers  to service_role;
grant select, insert, update, delete on public.affaire_documents to authenticated;
grant select, insert, update, delete on public.affaire_documents to service_role;

-- ─── Règles ─────────────────────────────────────────────────────────────────
alter table public.affaire_dossiers  enable row level security;
alter table public.affaire_documents enable row level security;

drop policy if exists "Lecture des membres" on public.affaire_dossiers;
drop policy if exists "Écriture agence" on public.affaire_dossiers;
create policy "Lecture des membres" on public.affaire_dossiers
  for select to authenticated using (public.acces_affaire(affaire_id));
create policy "Écriture agence" on public.affaire_dossiers
  for all to authenticated using (public.est_agence()) with check (public.est_agence());

drop policy if exists "Agence seule" on public.affaire_documents;
create policy "Agence seule" on public.affaire_documents
  for all to authenticated using (public.est_agence()) with check (public.est_agence());

-- Règles restrictives de la 060 : seuls ceux qui peuvent modifier l'affaire
do $$
declare
  t text;
  condition text := 'not public.est_agence() or public.peut_modifier_affaire(affaire_id)';
begin
  foreach t in array array['affaire_dossiers', 'affaire_documents'] loop
    execute format('drop policy if exists "Collaborateurs : ajout" on public.%I', t);
    execute format('drop policy if exists "Collaborateurs : modification" on public.%I', t);
    execute format('drop policy if exists "Collaborateurs : suppression" on public.%I', t);
    execute format('create policy "Collaborateurs : ajout" on public.%I as restrictive for insert to authenticated with check (%s)', t, condition);
    execute format('create policy "Collaborateurs : modification" on public.%I as restrictive for update to authenticated using (%s) with check (%s)', t, condition, condition);
    execute format('create policy "Collaborateurs : suppression" on public.%I as restrictive for delete to authenticated using (%s)', t, condition);
  end loop;
end $$;

-- ─── Stockage privé `documents` (tout format, 25 Mo par fichier) ────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 26214400, null)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Agence documents" on storage.objects;
create policy "Agence documents" on storage.objects
  for all to authenticated
  using (bucket_id = 'documents' and public.est_agence())
  with check (bucket_id = 'documents' and public.est_agence());

-- Règles restrictives de la 060 (rejouées par la 077 et la 088), avec
-- `documents` dans la liste des espaces rangés par affaire : la liste est
-- complète, toute future migration qui ajoute un stockage la répète en entier.
do $$
declare
  condition text := 'bucket_id not in (''cr-photos'', ''cr-plans'', ''cr-archives'', ''audio-temporaire'', ''edl'', ''devis'', ''documents'')'
    || ' or not public.est_agence() or public.peut_modifier_affaire(public.affaire_du_chemin(name))';
begin
  execute 'drop policy if exists "Collaborateurs : dépôt" on storage.objects';
  execute 'drop policy if exists "Collaborateurs : modification" on storage.objects';
  execute 'drop policy if exists "Collaborateurs : suppression" on storage.objects';
  execute format('create policy "Collaborateurs : dépôt" on storage.objects as restrictive for insert to authenticated with check (%s)', condition);
  execute format('create policy "Collaborateurs : modification" on storage.objects as restrictive for update to authenticated using (%s) with check (%s)', condition, condition);
  execute format('create policy "Collaborateurs : suppression" on storage.objects as restrictive for delete to authenticated using (%s)', condition);
end $$;

-- ─── Fichiers inutilisés : fonction de la 088 + le stockage `documents` ─────
-- La fonction cite la colonne des devis de la 088 : ajoutée ici (comme le
-- fait la 088, sans effet si elle est passée), sinon la 095 échouait sur une
-- base où la 088 manque.
alter table public.lignes_financieres add column if not exists devis_chemin text;
alter table public.lignes_financieres add column if not exists devis_nom    text;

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
      or
      (o.bucket_id = 'documents' and not exists (
        select 1 from public.affaire_documents d where d.chemin = o.name))
    )
  order by o.bucket_id, o.name
$$;

revoke all on function fichiers_orphelins() from public, anon;
grant execute on function fichiers_orphelins() to authenticated;

notify pgrst, 'reload schema';
