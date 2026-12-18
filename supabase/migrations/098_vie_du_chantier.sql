-- 098 — « Vie du chantier » dans les comptes rendus.
--
-- Demande de l'agence (2026-12-18) : à chaque visite, des photos et quelques
-- mots sur l'avancement général du chantier, sans les adresser à un lot.
-- Partie imprimée dans le CR, juste avant les remarques ; elle repart à vide
-- à chaque visite (seules les photos de la visite).
--
-- Une entrée est une ligne `cr_remarques` rangée dans la section de type
-- `vie_chantier` : photos, verrou des CR émis (037), droits (050, 052, 060)
-- et hors ligne fonctionnent sans rien de plus. Mais une entrée n'est pas une
-- remarque suivie : elle ne prend pas de numéro (la suite des numéros des
-- remarques ne se troue pas). Logique : `vieChantierLogique.js`.
--
-- Aucune table créée : pas de droits d'API à donner. Rejouable.

alter table cr_sections drop constraint if exists cr_sections_type_section_check;
alter table cr_sections
  add constraint cr_sections_type_section_check
  check (type_section in ('general', 'interlocuteurs', 'intervenants', 'equipe', 'entreprises', 'vie_chantier'));

-- Reprise de la 054, seule différence : pas de numéro pour une entrée de la
-- Vie du chantier
create or replace function cr_remarque_suivi() returns trigger
language plpgsql as $$
begin
  if new.parent_id is null and tg_op = 'INSERT' then
    new.suivi_id := coalesce(new.suivi_id, new.id);
    if new.numero is null and new.affaire_id is not null
       and not exists (select 1 from cr_sections s where s.id = new.section_id and s.type_section = 'vie_chantier') then
      -- Deux remarques créées au même instant ne doivent pas prendre le même numéro
      perform pg_advisory_xact_lock(hashtext('cr_remarques_numero:' || new.affaire_id::text));
      select coalesce(max(numero), 0) + 1 into new.numero
      from cr_remarques where affaire_id = new.affaire_id;
    end if;
  end if;

  -- La case « clos » ne compte que si elle vient d'être cochée (onglet ouvert
  -- avant la mise à jour) ; sinon le statut fait foi. Vaut pour une suite comme
  -- pour une remarque.
  new.statut := cr_statut_normalise(new.statut,
    case when tg_op = 'INSERT' then new.est_clos else new.est_clos and not old.est_clos end);
  new.est_clos := new.statut in ('fait', 'annule');
  if new.est_clos then
    if tg_op = 'INSERT' or not old.est_clos then
      new.date_cloture := coalesce(case when tg_op = 'INSERT' then new.date_cloture end, current_date);
    else
      new.date_cloture := coalesce(new.date_cloture, old.date_cloture, current_date);
    end if;
  else
    new.date_cloture := null;
    if new.parent_id is null then new.cloture_reportee := false; end if;
  end if;
  return new;
end $$;

-- Sonde de l'application : présente, la Vie du chantier s'affiche
create or replace function public.vie_chantier_disponible() returns boolean
language sql stable as $$ select true $$;

grant execute on function public.vie_chantier_disponible() to authenticated;

notify pgrst, 'reload schema';
