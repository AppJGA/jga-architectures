// ─── Facturation : lectures et écritures ─────────────────────────────────────
//
// Les échéances sont lues dans les plannings (rien n'est recopié tant
// qu'elles ne sont pas traitées) ; le suivi vit dans `facturation_suivi`
// (migration 091). Supabase ne lève pas d'exception : chaque erreur est
// relancée ici.

import { supabase } from '../core/supabase/client'

const absente = (error) => ['PGRST205', '42P01'].includes(error?.code)
const colonneAbsente = (error) => ['PGRST204', '42703'].includes(error?.code) || /a_facturer/.test(error?.message ?? '')

function verifier({ data, error }) {
  if (error) throw error
  return data ?? []
}

/**
 * Tout ce que le module affiche.
 * @returns { disponible (migration 091 passée), affaires, collaborateurs, profils, jalonsChantier, jalonsEtude, suivis }
 */
export async function chargerFacturation() {
  const [affaires, collaborateurs, profils, jalonsChantier, jalonsEtude, suivis] = await Promise.all([
    supabase.from('affaires').select('id, code_affaire, nom, phase').order('code_affaire'),
    supabase.from('affaire_collaborateurs').select('affaire_id, user_id, role'),
    supabase.from('profiles').select('*').eq('type_compte', 'agence'),
    supabase.from('planning_jalons').select('*').eq('a_facturer', true),
    supabase.from('planning_etude_jalons').select('*').eq('a_facturer', true),
    supabase.from('facturation_suivi').select('*'),
  ])
  if (absente(suivis.error) || colonneAbsente(jalonsChantier.error) || colonneAbsente(jalonsEtude.error)) {
    return { disponible: false }
  }
  return {
    disponible: true,
    affaires: verifier(affaires), collaborateurs: verifier(collaborateurs), profils: verifier(profils),
    jalonsChantier: verifier(jalonsChantier), jalonsEtude: verifier(jalonsEtude), suivis: verifier(suivis),
  }
}

/** Le minimum pour compter les facturations à lancer (cloche, bulle d'accueil). */
export async function chargerCompteur() {
  const [affaires, jalonsChantier, jalonsEtude, suivis] = await Promise.all([
    supabase.from('affaires').select('id, code_affaire, nom'),
    supabase.from('planning_jalons').select('id, affaire_id, label, date, a_facturer').eq('a_facturer', true),
    supabase.from('planning_etude_jalons').select('id, affaire_id, label, semaine, annee, a_facturer').eq('a_facturer', true),
    supabase.from('facturation_suivi').select('origine, jalon_id, affaire_id, copie_libelle, copie_date, statut'),
  ])
  if (suivis.error || jalonsChantier.error || jalonsEtude.error || affaires.error) return null
  return { affaires: affaires.data, jalonsChantier: jalonsChantier.data, jalonsEtude: jalonsEtude.data, suivis: suivis.data }
}

/** Une ligne par échéance : enregistrer de nouveau la remplace. */
export async function enregistrerSuivi(ligne) {
  const { data, error } = await supabase.from('facturation_suivi')
    .upsert(ligne, { onConflict: 'origine,jalon_id' }).select().single()
  if (error) throw error
  return data
}

/** L'échéance redevient « à facturer ». Une suppression refusée ne rend pas d'erreur : on compte. */
export async function annulerSuivi(id) {
  const { data, error } = await supabase.from('facturation_suivi').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw Object.assign(new Error('Rien n’a été modifié (droits insuffisants ?)'), { code: 'PGRST116' })
}

// ─── Case « à facturer » d'une échéance de planning ──────────────────────────

const TABLE_JALONS = { etude: 'planning_etude_jalons', chantier: 'planning_jalons' }

/** Coche ou décoche une échéance ; compte les lignes (un refus RLS ne rend pas d'erreur). */
export async function marquerAFacturer(origine, jalonId, valeur) {
  const { data, error } = await supabase.from(TABLE_JALONS[origine]).update({ a_facturer: valeur }).eq('id', jalonId).select('id')
  if (error) throw error
  if (!data?.length) throw Object.assign(new Error('Échéance non modifiée (droits insuffisants ?)'), { code: 'PGRST116' })
}

export const MESSAGE_MIGRATION = 'La migration 091 (facturation) n’est pas encore passée dans Supabase.'
export const estColonneFacturationAbsente = colonneAbsente
