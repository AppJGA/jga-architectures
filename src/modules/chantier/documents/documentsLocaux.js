// ─── Documents emportés sur l'appareil ───────────────────────────────────────
//
// Tous les documents de l'affaire sont recopiés sur l'appareil pour la visite
// sans réseau (choix de l'agence). Base IndexedDB à part (`jga-documents`) :
// celle des visites (`jga-visite`) a son propre budget, pris par les plans et
// les photos. Un document ne change jamais de fichier (un nouvel envoi a un
// nouveau chemin) : une copie présente est toujours la bonne.

import { copiesPerimees } from './documentsLogique'

const BASE = 'jga-documents'
const MAGASIN = 'fichiers'

// Budget large (fiches produits, attestations : quelques Mo chacune), mais
// fini : au-delà, les derniers documents restent à lire avec du réseau.
export const BUDGET_DOCUMENTS = 300 * 1024 * 1024

let ouverture = null

function ouvrir() {
  if (ouverture) return ouverture
  ouverture = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('Ce navigateur ne garde rien hors ligne.')); return }
    const demande = indexedDB.open(BASE, 1)
    demande.onupgradeneeded = () => {
      if (!demande.result.objectStoreNames.contains(MAGASIN)) demande.result.createObjectStore(MAGASIN, { keyPath: 'chemin' })
    }
    demande.onsuccess = () => resolve(demande.result)
    demande.onerror = () => reject(demande.error)
  })
  ouverture.catch(() => { ouverture = null })
  return ouverture
}

function transaction(mode, action) {
  return ouvrir().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(MAGASIN, mode)
    const resultat = action(tx.objectStore(MAGASIN))
    tx.oncomplete = () => resolve(resultat?.result ?? resultat)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }))
}

/** Le fichier gardé sur l'appareil, ou null. */
export async function lireCopie(chemin) {
  try {
    const ligne = await transaction('readonly', (m) => m.get(chemin))
    return ligne?.blob ?? null
  } catch { return null }
}

export async function garderCopie(chemin, blob) {
  try { await transaction('readwrite', (m) => m.put({ chemin, blob, octets: blob.size, le: Date.now() })) } catch { /* quota, navigation privée */ }
}

async function lignes() {
  try { return (await transaction('readonly', (m) => m.getAll())) ?? [] } catch { return [] }
}

/**
 * Recopie les fichiers manquants et retire les copies que l'affaire n'utilise
 * plus. Rend { gardes, total }.
 * @param telecharger (chemin) → Blob
 */
export async function garderDocuments(affaireId, chemins, telecharger, budget = BUDGET_DOCUMENTS) {
  const presentes = await lignes()
  const utiles = new Set(chemins)
  for (const chemin of copiesPerimees(affaireId, presentes.map((l) => l.chemin), chemins)) {
    await transaction('readwrite', (m) => m.delete(chemin)).catch(() => {})
  }
  const deja = new Map(presentes.filter((l) => utiles.has(l.chemin)).map((l) => [l.chemin, l.octets ?? 0]))
  let octets = presentes.filter((l) => !l.chemin.startsWith(`${affaireId}/`)).reduce((s, l) => s + (l.octets ?? 0), 0)
    + [...deja.values()].reduce((s, n) => s + n, 0)
  let gardes = deja.size
  for (const chemin of chemins) {
    if (deja.has(chemin)) continue
    if (octets >= budget) break
    try {
      const blob = await telecharger(chemin)
      if (octets + blob.size > budget) break
      await garderCopie(chemin, blob)
      octets += blob.size
      gardes++
    } catch {
      // Réseau coupé en route : les suivants restent tentés
    }
  }
  return { gardes, total: chemins.length }
}
