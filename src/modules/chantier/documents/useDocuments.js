import { useCallback, useEffect, useState } from 'react'
import {
  lireDocuments, creerDossier, renommerDossier, supprimerDossier, deplacerDocument, deplacerPlan,
  renommerDocument, envoyerDocument, supprimerDocument, telechargerDocument,
} from './documentsDonnees'
import { lireCopie, garderCopie } from './documentsLocaux'

/**
 * Dossiers et documents d'une affaire (migration 095). Sans réseau, la liste
 * vient de la mémoire du service worker et les fichiers des copies de
 * l'appareil. `recharger` relit après chaque geste.
 */
export function useDocuments(affaireId) {
  const [etat, setEtat] = useState({ dossiers: [], documents: [], disponible: true, charge: false })

  const recharger = useCallback(async () => {
    if (!affaireId) return
    const r = await lireDocuments(affaireId)
    setEtat({ ...r, charge: true })
  }, [affaireId])

  useEffect(() => {
    if (!affaireId) return
    let abandon = false
    lireDocuments(affaireId)
      .then((r) => { if (!abandon) setEtat({ ...r, charge: true }) })
      .catch((err) => {
        console.warn('Documents :', err)
        if (!abandon) setEtat((e) => ({ ...e, charge: true }))
      })
    return () => { abandon = true }
  }, [affaireId])

  // Toute écriture relit la liste, réussie ou non : l'écran montre la base
  const puis = useCallback((fn) => async (...args) => {
    try { return await fn(...args) } finally { await recharger().catch(() => {}) }
  }, [recharger])

  /** Le fichier d'un document : copie de l'appareil d'abord, sinon téléchargé et gardé. */
  const lire = useCallback(async (chemin) => {
    const copie = await lireCopie(chemin)
    if (copie) return copie
    const blob = await telechargerDocument(chemin)
    await garderCopie(chemin, blob)
    return blob
  }, [])

  return {
    ...etat,
    recharger,
    lire,
    creerDossier: puis((options) => creerDossier(affaireId, options)),
    renommerDossier: puis(renommerDossier),
    supprimerDossier: puis(supprimerDossier),
    deplacerDocument: puis(deplacerDocument),
    deplacerPlan,
    renommerDocument: puis(renommerDocument),
    supprimerDocument: puis(supprimerDocument),
    // Sans relecture : un envoi de plusieurs fichiers relit une fois à la fin
    envoyerDocument: (fichier, dossierId) => envoyerDocument(affaireId, fichier, dossierId),
  }
}
