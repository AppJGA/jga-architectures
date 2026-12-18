-- 093 — Sous-tâches du planning de chantier.
--
-- Demande de l'agence (2026-12-18) : détailler une zone (ou un lot) en
-- découpant chaque tâche en sous-tâches. Conception :
-- docs/superpowers/specs/2026-12-18-sous-taches-planning-design.md.
--
-- Une sous-tâche est une ligne du planning rattachée à sa tâche mère. La mère
-- garde ses dates et son avancement en base : les autres écrans (tableau de
-- bord, comptes rendus, suivi financier) continuent de la lire seule. Ses
-- dates sont tenues par l'éditeur ; son avancement par le déclencheur
-- ci-dessous, pour qu'un pointage de visite envoyé plus tard par la file
-- hors ligne la mette à jour aussi.
--
-- Table existante : ni droits d'API ni règles à ajouter (celles de 050 et 060
-- couvrent la colonne). Rejouable.

alter table public.planning
  add column if not exists parent_id bigint references public.planning(id) on delete cascade;

create index if not exists planning_parent_id_idx on public.planning(parent_id);

-- Un seul niveau : une mère n'est pas elle-même une sous-tâche, et une tâche
-- qui a des sous-tâches ne devient pas sous-tâche.
create or replace function public.planning_sous_tache_garde() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is null then return new; end if;
  if new.parent_id = new.id then
    raise exception 'Une tâche ne peut pas être sa propre sous-tâche.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.planning p where p.id = new.parent_id and p.parent_id is not null) then
    raise exception 'Une sous-tâche ne se découpe pas à son tour.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.planning p where p.parent_id = new.id) then
    raise exception 'Une tâche détaillée ne devient pas sous-tâche.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists planning_sous_tache_garde on public.planning;
create trigger planning_sous_tache_garde
  before insert or update of parent_id on public.planning
  for each row execute function public.planning_sous_tache_garde();

-- Avancement de la mère : moyenne de ses sous-tâches pondérée par leur durée
-- (même règle que `avancementMere`, sousTaches.js — à modifier ensemble).
create or replace function public.planning_recalculer_mere(p_mere bigint) returns void
language plpgsql set search_path = '' as $$
declare
  v_total numeric;
  v_fait numeric;
begin
  if p_mere is null then return; end if;
  select sum(greatest(1, coalesce(duree, 1))), sum(greatest(1, coalesce(duree, 1)) * least(100, greatest(0, coalesce(avancement, 0))))
    into v_total, v_fait
    from public.planning where parent_id = p_mere;
  if v_total is null or v_total = 0 then return; end if;
  update public.planning
     set avancement = round(v_fait / v_total)
   where id = p_mere and avancement is distinct from round(v_fait / v_total);
end $$;

create or replace function public.planning_avancement_mere() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.planning_recalculer_mere(new.parent_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.parent_id is distinct from new.parent_id) then
    perform public.planning_recalculer_mere(old.parent_id);
  end if;
  return null;
end $$;

drop trigger if exists planning_avancement_mere on public.planning;
create trigger planning_avancement_mere
  after insert or delete or update of avancement, duree, parent_id on public.planning
  for each row execute function public.planning_avancement_mere();

notify pgrst, 'reload schema';
