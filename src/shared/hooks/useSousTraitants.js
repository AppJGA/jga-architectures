import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../../core/supabase/client'

// ─── Sous-traitants des lots d'une affaire (migration 086) ───────────────────
// Déclarés dans Entreprises & Lots, montrés dans le suivi financier. Sans la
// migration : `disponible` faux, la carte ne s'affiche pas.

const absente = (error) => ['42P01', 'PGRST205'].includes(error?.code)

export function useSousTraitants(affaireId) {
  const [liste, setListe] = useState([])
  const [disponible, setDisponible] = useState(false)

  const lire = useCallback(async () => {
    if (!affaireId) return
    const { data, error } = await supabase.from('sous_traitants').select('*').eq('affaire_id', affaireId).order('ordre')
    if (error) { setDisponible(!absente(error)); return }
    setDisponible(true)
    setListe(data ?? [])
  }, [affaireId])

  useEffect(() => {
    let abandon = false
    if (!affaireId) return undefined
    supabase.from('sous_traitants').select('*').eq('affaire_id', affaireId).order('ordre').then(({ data, error }) => {
      if (abandon) return
      setDisponible(!error || !absente(error))
      if (!error) setListe(data ?? [])
    })
    return () => { abandon = true }
  }, [affaireId])

  const enregistrer = async (sousTraitant) => {
    const { id, ...champs } = sousTraitant
    const { error } = id
      ? await supabase.from('sous_traitants').update(champs).eq('id', id)
      : await supabase.from('sous_traitants').insert({ ...champs, affaire_id: affaireId })
    if (!error) await lire()
    return { error }
  }

  const supprimer = async (id) => {
    // Compter les lignes : un refus RLS ne rend pas d'erreur
    const { data, error } = await supabase.from('sous_traitants').delete().eq('id', id).select('id')
    if (!error) await lire()
    return { error: error ?? (data?.length ? null : { message: 'Suppression refusée.' }) }
  }

  return { liste, disponible, enregistrer, supprimer }
}
