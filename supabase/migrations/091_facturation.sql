-- 091 — Suivi des facturations (bulle « Facturation » de l'accueil).
--
-- Demande de l'agence (2026-12-17) : le personnel administratif suit, pour
-- toutes les affaires, les échéances à l'issue desquelles une facture doit
-- partir (rendus d'études, réception de chantier), et reçoit une
-- notification le jour prévu. Conception :
-- docs/superpowers/specs/2026-12-17-facturation-design.md.
--
-- 1. Une case « à facturer » sur les échéances des deux plannings.
-- 2. Le statut « Administratif » d'un compte, désigné par un associé (ou
--    l'administrateur) comme les associés (067, 068).
-- 3. Le suivi de chaque échéance traitée (facturée / ne pas facturer), avec
--    la copie de son libellé et de sa date : l'historique survit à un
--    déplacement, une case décochée ou une échéance supprimée.
-- 4. Les appareils abonnés aux notifications, et ce qui a déjà été notifié
--    (jamais deux fois la même échéance au même jour prévu).
--
-- Tables créées après le 2026-10-30 : droits d'API donnés ici. Pas de règle
-- restrictive `peut_modifier_affaire` (060) sur le suivi : il est tenu par
-- l'administration de l'agence, qui n'est collaboratrice d'aucune affaire.
-- Rejouable.

-- ─── 1. La case des échéances ────────────────────────────────────────────────

alter table public.planning_jalons add column if not exists a_facturer boolean not null default false;
alter table public.planning_etude_jalons add column if not exists a_facturer boolean not null default false;

-- Cocher la case ne modifie pas l'échéance aux yeux de Notion (071 : « la
-- modification la plus récente l'emporte ») : sans cela, cocher après un
-- déplacement fait dans Notion ramènerait l'ancienne date de l'app.
create or replace function public.jalons_modifie_le() returns trigger language plpgsql as $$
begin
  if (to_jsonb(new) - 'a_facturer' - 'modifie_le') = (to_jsonb(old) - 'a_facturer' - 'modifie_le') then
    new.modifie_le := old.modifie_le;
  else
    new.modifie_le := now();
  end if;
  return new;
end $$;

-- ─── 2. Le statut « Administratif » ──────────────────────────────────────────

alter table public.profiles add column if not exists est_administratif boolean not null default false;

create or replace function public.est_administratif() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.est_administratif and p.type_compte = 'agence' from public.profiles p where p.id = auth.uid()), false)
$$;

-- Qui ouvre la bulle « Facturation » : l'administration, les associés et
-- l'administrateur
create or replace function public.acces_facturation() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.est_administratif() or public.acces_gestion()
$$;

grant execute on function public.est_administratif(), public.acces_facturation() to authenticated;

-- Le statut ne se prend pas soi-même : seuls un associé ou l'administrateur
-- le donnent (ou l'éditeur SQL, sans session)
create or replace function public.profils_verrou_administratif() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if new.est_administratif is distinct from old.est_administratif and not public.acces_gestion() then
    raise exception 'Seul un associé désigne le personnel administratif.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists profiles_verrou_administratif on public.profiles;
create trigger profiles_verrou_administratif
  before update on public.profiles
  for each row execute function public.profils_verrou_administratif();

-- Un compte ne modifie que sa propre fiche (003) : désigner passe par ici
create or replace function public.designer_administratif(compte uuid, valeur boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.acces_gestion() then
    raise exception 'Seul un associé désigne le personnel administratif.' using errcode = 'P0001';
  end if;
  if valeur and not exists (select 1 from public.profiles p where p.id = compte and p.type_compte = 'agence') then
    raise exception 'Seul un compte de l''agence peut être administratif.' using errcode = 'P0001';
  end if;
  update public.profiles set est_administratif = valeur where id = compte;
end $$;

revoke all on function public.designer_administratif(uuid, boolean) from public;
grant execute on function public.designer_administratif(uuid, boolean) to authenticated;

-- ─── 3. Le suivi des facturations ────────────────────────────────────────────
--
-- Une ligne par échéance traitée ; une échéance cochée sans ligne est « à
-- facturer » (ou « à venir »). `jalon_id` n'a pas de clé étrangère : il
-- désigne l'une ou l'autre table selon `origine`, et la ligne doit survivre
-- à la suppression de l'échéance.

create table if not exists public.facturation_suivi (
  id uuid primary key default gen_random_uuid(),
  affaire_id uuid not null references public.affaires(id) on delete cascade,
  origine text not null check (origine in ('etude', 'chantier')),
  jalon_id bigint not null,
  copie_libelle text not null,
  copie_date date not null,
  statut text not null check (statut in ('facturee', 'non_facturee')),
  facture_le date,
  numero_facture text,
  montant_ht numeric(12,2),
  note text,
  traite_par uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (origine, jalon_id)
);

alter table public.facturation_suivi enable row level security;

drop policy if exists "Facturation : lecture" on public.facturation_suivi;
drop policy if exists "Facturation : écriture" on public.facturation_suivi;
create policy "Facturation : lecture" on public.facturation_suivi
  for select to authenticated using (public.acces_facturation());
create policy "Facturation : écriture" on public.facturation_suivi
  for all to authenticated using (public.acces_facturation()) with check (public.acces_facturation());

grant select, insert, update, delete on public.facturation_suivi to authenticated;
grant select, insert, update, delete on public.facturation_suivi to service_role;

create or replace function public.facturation_suivi_maj() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists facturation_suivi_maj on public.facturation_suivi;
create trigger facturation_suivi_maj
  before update on public.facturation_suivi
  for each row execute function public.facturation_suivi_maj();

-- ─── 4. Notifications ────────────────────────────────────────────────────────
--
-- Un appareil abonné = une ligne. Un même appareil (même `endpoint`) peut
-- changer de compte : l'abonnement passe par `abonner_facturation`, qui le
-- reprend au compte courant.

create table if not exists public.facturation_abonnements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  appareil text,
  created_at timestamptz not null default now(),
  derniere_erreur text
);

alter table public.facturation_abonnements enable row level security;

drop policy if exists "Abonnements : les siens" on public.facturation_abonnements;
create policy "Abonnements : les siens" on public.facturation_abonnements
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.acces_facturation());

grant select, insert, update, delete on public.facturation_abonnements to authenticated;
grant select, insert, update, delete on public.facturation_abonnements to service_role;

create or replace function public.abonner_facturation(p_endpoint text, p_p256dh text, p_auth text, p_appareil text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.acces_facturation() then
    raise exception 'Réservé au suivi des facturations.' using errcode = 'P0001';
  end if;
  insert into public.facturation_abonnements (user_id, endpoint, p256dh, auth, appareil)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_appareil)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
        appareil = excluded.appareil, derniere_erreur = null;
end $$;

revoke all on function public.abonner_facturation(text, text, text, text) from public;
grant execute on function public.abonner_facturation(text, text, text, text) to authenticated;

-- Ce qui a été notifié : une échéance déplacée est notifiée de nouveau à sa
-- nouvelle date. Écrit par la tâche quotidienne (clé de service) seulement.
create table if not exists public.facturation_notifications (
  origine text not null check (origine in ('etude', 'chantier')),
  jalon_id bigint not null,
  date_prevue date not null,
  envoyee_le timestamptz not null default now(),
  primary key (origine, jalon_id, date_prevue)
);

alter table public.facturation_notifications enable row level security;

drop policy if exists "Notifications : lecture" on public.facturation_notifications;
create policy "Notifications : lecture" on public.facturation_notifications
  for select to authenticated using (public.acces_facturation());

grant select on public.facturation_notifications to authenticated;
grant select, insert, update, delete on public.facturation_notifications to service_role;

notify pgrst, 'reload schema';

-- Pour désigner le personnel administratif sans passer par l'écran, dans
-- l'éditeur SQL (adresse à remplacer ; jamais dans ce fichier, le dépôt est
-- public) :
--
--   update profiles set est_administratif = true where email = 'compta@exemple.fr';
