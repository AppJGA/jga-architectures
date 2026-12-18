import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../core/supabase/client'
import { erreurPortable, sansPortable } from '../telephones'
import { ecrireAvecReplis } from '../repliColonnes'

// Colonnes du marché ajoutées par la migration 086 (TVA du lot, garantie)
const COLONNES_MARCHE_086 = ['taux_tva', 'garantie', 'retenue_pct']
const erreurMarche086 = (error) => !!error && COLONNES_MARCHE_086.some(c => String(error.message ?? '').includes(c))
const sansMarche086 = (ligne) => {
  const copie = { ...ligne }
  for (const c of COLONNES_MARCHE_086) delete copie[c]
  return copie
}

// Sans la migration 087, une ligne sans entreprise est refusée (not null)
const erreurEntrepriseObligatoire = (error) =>
  error?.code === '23502' || (/entreprise_id/.test(String(error?.message ?? '')) && /null/.test(String(error?.message ?? '')))

function flattenLot(lot) {
  const le = lot.lot_entreprises?.[0] ?? null
  const e = le?.entreprises ?? null
  const i = le?.interlocuteurs ?? null
  return {
    id: lot.id,
    affaire_id: lot.affaire_id,
    numero: lot.numero,
    numero_affiche: lot.numero_affiche ?? null,
    nom: lot.nom,
    // Couleur du planning, reprise par les remarques des comptes rendus
    couleur: lot.couleur ?? null,
    ordre: lot.ordre,
    created_at: lot.created_at,
    lot_entreprise_id: le?.id ?? null,
    montant_marche_ht: le?.montant_marche_ht ?? null,
    montant_marche_ttc: le?.montant_marche_ttc ?? null,
    date_notification: le?.date_notification ?? null,
    observations: le?.observations ?? null,
    // Migration 086 : null = taux de l'affaire
    taux_tva: le?.taux_tva != null ? Number(le.taux_tva) : null,
    garantie: le?.garantie ?? 'retenue',
    retenue_pct: le?.retenue_pct != null ? Number(le.retenue_pct) : 5,
    marche_086: le ? 'garantie' in le : null,
    entreprise_id: e?.id ?? null,
    raison_sociale: e?.raison_sociale ?? null,
    adresse: e?.adresse ?? null,
    code_postal: e?.code_postal ?? null,
    ville: e?.ville ?? null,
    siret: e?.siret ?? null,
    entreprise_tel: e?.telephone ?? null,
    entreprise_portable: e?.telephone_portable ?? null,
    entreprise_email: e?.email ?? null,
    interlocuteur_id: i?.id ?? null,
    prenom: i?.prenom ?? null,
    nom_contact: i?.nom ?? null,
    fonction: i?.fonction ?? null,
    interlocuteur_tel: i?.telephone ?? null,
    interlocuteur_portable: i?.telephone_portable ?? null,
    interlocuteur_email: i?.email ?? null,
  }
}

export function useLotsEntreprises(affaireId) {
  const [lots, setLots] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetch = useCallback(async () => {
    if (!affaireId) return
    setLoading(true)
    const { data, error: err } = await supabase
      .from('lots')
      .select(`
        *,
        lot_entreprises(
          *,
          entreprises(*),
          interlocuteurs(*)
        )
      `)
      .eq('affaire_id', affaireId)
      .order('ordre', { ascending: true })
      .order('numero', { ascending: true })
    if (err) setError(err)
    else setLots((data ?? []).map(flattenLot))
    setLoading(false)
  }, [affaireId])

  useEffect(() => { fetch() }, [fetch])

  // `numero_affiche` (migration 063) peut manquer encore : on réessaie sans
  const ecrireLot = async (requete) => {
    let { error: err } = await requete(true)
    if (err && /numero_affiche/.test(err.message ?? '')) ({ error: err } = await requete(false))
    if (!err) await fetch()
    return { error: err }
  }

  const createLot = ({ numero, numero_affiche = null, nom, couleur }) => ecrireLot((avecTexte) => supabase.from('lots').insert({
    affaire_id: affaireId, numero, nom, ordre: numero, ...(couleur && { couleur }), ...(avecTexte ? { numero_affiche } : {}),
  }))

  const updateLot = (lotId, { numero, numero_affiche = null, nom, couleur }) => ecrireLot((avecTexte) => supabase
    .from('lots')
    .update({ numero, nom, ordre: numero, ...(couleur && { couleur }), ...(avecTexte ? { numero_affiche } : {}) })
    .eq('id', lotId))

  const deleteLot = async (lotId) => {
    const { error: err } = await supabase.from('lots').delete().eq('id', lotId)
    if (!err) await fetch()
    return { error: err }
  }

  // Une seule ligne `lot_entreprises` par lot porte l'entreprise retenue ET
  // le marché. Chaque écriture n'envoie que les champs fournis : changer
  // d'entreprise ne touche pas au marché, régler le marché ne touche pas à
  // l'entreprise (demande de l'agence, migration 087).
  const ecrireLigneLot = async (lotId, champsFournis) => {
    const lot = lots.find(l => l.id === lotId)
    const champs = Object.fromEntries(Object.entries(champsFournis).filter(([, v]) => v !== undefined))
    const replis = [[erreurMarche086, sansMarche086]]
    const { error: err } = lot?.lot_entreprise_id
      ? await ecrireAvecReplis((c) => supabase.from('lot_entreprises').update(c).eq('id', lot.lot_entreprise_id), champs, replis)
      : await ecrireAvecReplis((c) => supabase.from('lot_entreprises').insert(c), { lot_id: lotId, affaire_id: affaireId, ...champs }, replis)
    if (!err) await fetch()
    return { error: err }
  }

  const assignerEntreprise = (lotId, { entreprise_id, interlocuteur_id }) =>
    ecrireLigneLot(lotId, { entreprise_id, interlocuteur_id })

  // Marché d'un lot sans entreprise : refusé tant que la 087 n'est pas passée
  const enregistrerMarche = async (lotId, { montant_marche_ht, montant_marche_ttc, date_notification, observations, taux_tva, garantie, retenue_pct }) => {
    const res = await ecrireLigneLot(lotId, { montant_marche_ht, montant_marche_ttc, date_notification, observations, taux_tva, garantie, retenue_pct })
    if (res.error && erreurEntrepriseObligatoire(res.error)) {
      return { error: { message: 'Pour régler le marché d’un lot sans entreprise, la base doit recevoir la migration 087. En attendant, assignez d’abord une entreprise.' } }
    }
    return res
  }

  const retirerEntreprise = async (lotId) => {
    const lot = lots.find(l => l.id === lotId)
    if (!lot?.lot_entreprise_id) return { error: null }
    const { error: err } = await supabase
      .from('lot_entreprises')
      .delete()
      .eq('id', lot.lot_entreprise_id)
    if (!err) await fetch()
    return { error: err }
  }

  return { lots, loading, error, createLot, updateLot, deleteLot, assignerEntreprise, enregistrerMarche, retirerEntreprise, refetch: fetch }
}

export function useEntreprises() {
  const [entreprises, setEntreprises] = useState([])
  const [loading, setLoading] = useState(true)

  const fetch = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('entreprises')
      .select('*, interlocuteurs(id, prenom, nom, fonction, est_principal)')
      .order('raison_sociale', { ascending: true })
    setEntreprises(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { fetch() }, [fetch])

  const createEntreprise = async (data) => {
    // Type « entreprise » d'office ; retenté sans lui tant que la migration 072 manque
    const inserer = (champs) => supabase.from('entreprises').insert(champs).select().single()
    const sansType = (champs) => { const reste = { ...champs }; delete reste.type; return reste }
    const { data: result, error } = await ecrireAvecReplis(inserer, { type: 'entreprise', ...data }, [
      [(e) => ['42703', 'PGRST204'].includes(e.code) && /['"]type['"]|\.type\b/.test(e.message ?? ''), sansType],
      // Sans la migration 076, le portable rejoint le fixe
      [erreurPortable, sansPortable],
    ])
    if (!error) await fetch()
    return { data: result, error }
  }

  const updateEntreprise = async (id, data) => {
    const { error } = await ecrireAvecReplis((c) => supabase.from('entreprises').update(c).eq('id', id), data, [[erreurPortable, sansPortable]])
    if (!error) await fetch()
    return { error }
  }

  return { entreprises, loading, createEntreprise, updateEntreprise, refetch: fetch }
}

