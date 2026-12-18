// ─── Affaires de Notion : lecture, fiche créée, rattachement ─────────────────
//
// Par le passeur (api/notion.js). La liste est gardée deux minutes en mémoire :
// le tableau de bord de la gestion d'agence, la liste et « Nouvelle affaire »
// la demandent tour à tour. Règles dans affairesNotionLogique.js.

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../core/supabase/client'
import { appelerNotion } from './echeancesNotion'
import { referenceDepuisCode } from './affairesNotionLogique'

const DUREE_MEMOIRE = 2 * 60 * 1000
let memoire = null   // { promesse, le }

/** { fiches, equipe, complete, lueLe } ; lève une erreur si Notion ne répond pas. */
export function lireAffairesNotion({ fraiche = false } = {}) {
  if (!fraiche && memoire && Date.now() - memoire.le < DUREE_MEMOIRE) return memoire.promesse
  const promesse = appelerNotion({ action: 'affaires' }).then((r) => ({
    fiches: r.affaires ?? [], equipe: r.equipe ?? [], complete: r.complete !== false, lueLe: new Date(),
  }))
  memoire = { promesse, le: Date.now() }
  promesse.catch(() => { if (memoire?.promesse === promesse) memoire = null })
  return promesse
}

/**
 * État de la liste pour un écran : `chargement`, `ok` ou `indisponible`
 * (hors ligne, Notion non configuré, refus). Une lecture incomplète (plus de
 * 2 000 fiches) se montre, mais ne décide d'aucune création de fiche.
 */
export function useAffairesNotion({ actif = true } = {}) {
  const [etat, setEtat] = useState({ etat: actif ? 'chargement' : 'indisponible', fiches: [], equipe: [], complete: false, lueLe: null })
  const charger = useCallback(async ({ fraiche = false } = {}) => {
    if (!actif) return
    setEtat((e) => ({ ...e, etat: e.fiches.length ? e.etat : 'chargement' }))
    try {
      const r = await lireAffairesNotion({ fraiche })
      setEtat({ etat: 'ok', ...r })
    } catch (e) {
      setEtat((precedent) => ({ ...precedent, etat: 'indisponible', erreur: e?.code ?? e?.message ?? 'notion' }))
    }
  }, [actif])
  useEffect(() => { charger() }, [charger])
  return { ...etat, recharger: () => charger({ fraiche: true }) }
}

/** Crée (ou retrouve) la fiche Notion d'une affaire du portail : { id, url, existante }. */
export async function creerFicheNotion({ code_affaire: code, moa_nom: moa }) {
  const r = await appelerNotion({ action: 'creerAffaire', reference: referenceDepuisCode(code), moa: moa || null })
  memoire = null
  return r
}

// Sans la migration 097, la colonne manque : le rattachement passe par le numéro
export const erreurNotionPage = (error) => !!error && /notion_page_id/.test(String(error.message ?? ''))
export const sansNotionPage = (ligne) => {
  const copie = { ...ligne }
  delete copie.notion_page_id
  return copie
}

/** Note la fiche sur l'affaire. Un refus (droits, migration absente) ne gêne pas : le numéro relie encore. */
export async function lierFicheNotion(affaireId, pageId) {
  const { error } = await supabase.from('affaires').update({ notion_page_id: pageId }).eq('id', affaireId)
  if (error && !erreurNotionPage(error)) console.warn('Rattachement Notion :', error.message)
}
