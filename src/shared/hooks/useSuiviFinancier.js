import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../../core/supabase/client'
import { buildTableau } from '../../modules/chantier/financier/tableauLogique'
import { suiviSituations } from '../../modules/chantier/financier/situationsLogique'
import { avancementParLot } from '../../modules/chantier/comptes-rendus/avancementLogique'
import { ecrireAvecReplis } from '../repliColonnes'

// Table ou colonne absente : migration 086 pas encore passée
const absente = (error) => ['42P01', 'PGRST205', 'PGRST204', '42703'].includes(error?.code)
const COLONNES_086 = ['numero_avenant', 'date_devis', 'commentaire']
const erreur086 = (error) => !!error && COLONNES_086.some(c => String(error.message ?? '').includes(c))
const sans086 = (ligne) => {
  const copie = { ...ligne }
  for (const c of COLONNES_086) delete copie[c]
  return copie
}

// Une table de la 086 lue sans faire échouer le reste
async function lireOptionnelle(requete) {
  const { data, error } = await requete
  if (error) return { data: [], absente: absente(error), error: absente(error) ? null : error }
  return { data: data ?? [], absente: false, error: null }
}

export function useSuiviFinancier(affaireId, affaire) {
  const tva = affaire?.taux_tva ?? 1.20
  const [brut, setBrut] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // La roue d'attente ne sert qu'au premier chargement : remise à chaque
  // relecture (après un enregistrement), elle remplaçait tout le module et
  // la liste repartait en haut, loin du lot qu'on venait de modifier.
  const fetch = useCallback(async () => {
    if (!affaireId) return

    const [{ data: lotsData, error: e1 }, { data: lignesData, error: e2 }, { data: ftmsData }, sousTraitants, situations, cases, planning] = await Promise.all([
      supabase
        .from('lots')
        // `*` : les colonnes de la 086 (TVA, garantie, DGD) quand la base les a
        .select('*, lot_entreprises(*, entreprises(raison_sociale))')
        .eq('affaire_id', affaireId)
        .order('ordre', { ascending: true })
        .order('numero', { ascending: true }),
      supabase
        .from('lignes_financieres')
        .select('*')
        .eq('affaire_id', affaireId)
        .order('ordre', { ascending: true }),
      supabase
        .from('ftm')
        .select('id, numero, ligne_financiere_id')
        .eq('affaire_id', affaireId),
      lireOptionnelle(supabase.from('sous_traitants').select('*').eq('affaire_id', affaireId).order('ordre')),
      lireOptionnelle(supabase.from('situations').select('*').eq('affaire_id', affaireId).order('numero')),
      lireOptionnelle(supabase.from('situations_lots').select('*').eq('affaire_id', affaireId)),
      lireOptionnelle(supabase.from('planning').select('id, lot_id, debut, duree, avancement').eq('affaire_id', affaireId)),
    ])

    const echec = e1 ?? e2 ?? sousTraitants.error ?? situations.error ?? cases.error
    if (echec) setError(echec)
    else {
      setError(null)
      setBrut({
        lotsData: lotsData ?? [], lignesData: lignesData ?? [], ftmsData: ftmsData ?? [],
        sousTraitants: sousTraitants.data, situations: situations.data, cases: cases.data,
        taches: planning.data,
        disponible: !situations.absente && !cases.absente && !sousTraitants.absente,
      })
    }
    setLoading(false)
  }, [affaireId])

  useEffect(() => { fetch() }, [fetch])

  const tableau = useMemo(
    () => (brut ? buildTableau(brut.lotsData, brut.lignesData, brut.ftmsData, tva, brut.sousTraitants) : { lots: [], totaux: {} }),
    [brut, tva],
  )
  const suivi = useMemo(() => {
    if (!brut) return { colonnes: [], lignes: [], totaux: {} }
    const lots = tableau.lots.filter(l => !l.sansLot)
    const avancements = avancementParLot(brut.taches, lots, { date: new Date().toISOString().slice(0, 10) })
    return suiviSituations(tableau.lots, brut.situations, brut.cases, { avancements })
  }, [brut, tableau])

  // Les champs de la 086 (avenant, date du devis, commentaire) sont retirés
  // si la base ne les a pas encore
  const ecrireLigne = (requete, donnees) => ecrireAvecReplis(requete, donnees, [[erreur086, sans086]])

  const addLigne = async (data) => {
    const { error: err } = await ecrireLigne((d) => supabase.from('lignes_financieres').insert(d), { ...data, affaire_id: affaireId })
    if (!err) await fetch()
    return { error: err }
  }

  const updateLigne = async (id, data) => {
    const { error: err } = await ecrireLigne((d) => supabase.from('lignes_financieres').update(d).eq('id', id), data)
    if (!err) await fetch()
    return { error: err }
  }

  const deleteLigne = async (id) => {
    const { error: err } = await supabase.from('lignes_financieres').delete().eq('id', id)
    if (!err) await fetch()
    return { error: err }
  }

  // ── Situations ─────────────────────────────────────────────────────────────
  const ajouterSituation = async ({ numero, date }) => {
    const { error: err } = await supabase.from('situations').insert({ affaire_id: affaireId, numero, date: date || null })
    if (!err) await fetch()
    return { error: err }
  }

  const modifierSituation = async (id, champs) => {
    const { error: err } = await supabase.from('situations').update(champs).eq('id', id)
    if (!err) await fetch()
    return { error: err }
  }

  const supprimerSituation = async (id) => {
    // Compter les lignes : un refus RLS ne rend pas d'erreur
    const { data, error: err } = await supabase.from('situations').delete().eq('id', id).select('id')
    if (!err) await fetch()
    return { error: err ?? (data?.length ? null : { message: 'Suppression refusée.' }) }
  }

  // Une case : montant (null = vider) et « sans retenue »
  const ecrireCase = async (situationId, lotId, champs) => {
    const existante = brut?.cases.find(c => c.situation_id === situationId && c.lot_id === lotId)
    let err
    if (existante && champs.montant_ht === null && !(champs.sans_retenue ?? existante.sans_retenue)) {
      ({ error: err } = await supabase.from('situations_lots').delete().eq('id', existante.id))
    } else if (existante) {
      ({ error: err } = await supabase.from('situations_lots').update({ ...champs, montant_ht: champs.montant_ht ?? existante.montant_ht ?? 0 }).eq('id', existante.id))
    } else {
      ({ error: err } = await supabase.from('situations_lots').insert({
        affaire_id: affaireId, situation_id: situationId, lot_id: lotId,
        montant_ht: champs.montant_ht ?? 0, sans_retenue: !!champs.sans_retenue,
      }))
    }
    if (!err) await fetch()
    return { error: err }
  }

  // ── Marché d'un lot : DGD (le reste se règle dans Entreprises et lots) ─────
  const modifierMarche = async (lotEntrepriseId, champs) => {
    const { data, error: err } = await supabase.from('lot_entreprises').update(champs).eq('id', lotEntrepriseId).select('id')
    if (!err) await fetch()
    return { error: err ?? (data?.length ? null : { message: 'Modification refusée.' }) }
  }

  return {
    tableau, suivi, loading, error,
    situationsDisponibles: !!brut?.disponible,
    addLigne, updateLigne, deleteLigne,
    ajouterSituation, modifierSituation, supprimerSituation, ecrireCase, modifierMarche,
    refetch: fetch,
  }
}
