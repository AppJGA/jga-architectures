// ─── Documents de l'affaire : échanges avec Supabase ─────────────────────────
//
// Dossiers et documents de la migration 095. Les plans restent dans leurs
// tables (041) : seul leur `dossier_id` est écrit ici. Une écriture refusée par
// une règle RLS ne rend pas d'erreur : les mises à jour et suppressions
// comptent leurs lignes.

import { supabase } from '../../../core/supabase/client'
import { photosIndisponibles } from '../comptes-rendus/photosStockage'
import { cheminDocument, nomDocumentPropose } from './documentsLogique'

export const BUCKET_DOCUMENTS = 'documents'

const REFUS = 'Modification refusée : vous ne pouvez pas modifier cette affaire.'

// Colonne `dossier_id` absente des plans : migration 095 pas encore passée
const colonneManquante = (error) => error?.code === '42703' || error?.code === 'PGRST204'

/** Dossiers et documents ; `disponible` faux avant la migration 095. */
export async function lireDocuments(affaireId) {
  const [dossiers, documents] = await Promise.all([
    supabase.from('affaire_dossiers').select('*').eq('affaire_id', affaireId),
    supabase.from('affaire_documents').select('*').eq('affaire_id', affaireId),
  ])
  if (dossiers.error) {
    if (photosIndisponibles(dossiers.error)) return { disponible: false, dossiers: [], documents: [] }
    throw dossiers.error
  }
  if (documents.error) {
    if (photosIndisponibles(documents.error)) return { disponible: false, dossiers: [], documents: [] }
    throw documents.error
  }
  return { disponible: true, dossiers: dossiers.data ?? [], documents: documents.data ?? [] }
}

export async function creerDossier(affaireId, { nom, dansPlans = false }) {
  const { data, error } = await supabase.from('affaire_dossiers')
    .insert({ affaire_id: affaireId, nom: nom.trim(), dans_plans: dansPlans }).select().single()
  if (error) throw error
  return data
}

async function verifierLignes(requete) {
  const { data, error } = await requete.select('id')
  if (error) throw error
  if (!data?.length) throw new Error(REFUS)
  return data
}

export const renommerDossier = (id, nom) =>
  verifierLignes(supabase.from('affaire_dossiers').update({ nom: nom.trim() }).eq('id', id))

// Son contenu remonte d'un niveau (`on delete set null`) : rien n'est perdu
export const supprimerDossier = (id) =>
  verifierLignes(supabase.from('affaire_dossiers').delete().eq('id', id))

export const deplacerDocument = (id, dossierId) =>
  verifierLignes(supabase.from('affaire_documents').update({ dossier_id: dossierId }).eq('id', id))

export async function deplacerPlan(id, dossierId) {
  try {
    await verifierLignes(supabase.from('affaire_plans').update({ dossier_id: dossierId }).eq('id', id))
  } catch (err) {
    if (colonneManquante(err)) throw new Error('Ranger les plans demande la migration 095 dans Supabase.', { cause: err })
    throw err
  }
}

export const renommerDocument = (id, nom) =>
  verifierLignes(supabase.from('affaire_documents').update({ nom: nom.trim() }).eq('id', id))

/**
 * Envoie un fichier tel quel puis écrit sa ligne ; si la ligne est refusée,
 * le fichier repart (pas d'orphelin).
 */
export async function envoyerDocument(affaireId, fichier, dossierId = null) {
  const id = crypto.randomUUID()
  const chemin = cheminDocument(affaireId, id, fichier.name)
  const stockage = supabase.storage.from(BUCKET_DOCUMENTS)
  const envoi = await stockage.upload(chemin, fichier, {
    contentType: fichier.type || 'application/octet-stream', cacheControl: '31536000', upsert: false,
  })
  if (envoi.error) throw envoi.error
  const { data, error } = await supabase.from('affaire_documents').insert({
    id, affaire_id: affaireId, dossier_id: dossierId, chemin,
    nom: nomDocumentPropose(fichier.name), nom_fichier: fichier.name,
    type_mime: fichier.type || null, taille: fichier.size,
  }).select().single()
  if (error) {
    await stockage.remove([chemin])
    throw error
  }
  return data
}

/** Ligne d'abord, fichier ensuite : un fichier resté seul part au nettoyage. */
export async function supprimerDocument(document) {
  await verifierLignes(supabase.from('affaire_documents').delete().eq('id', document.id))
  const { error } = await supabase.storage.from(BUCKET_DOCUMENTS).remove([document.chemin])
  if (error) console.warn('Fichier du document :', error)
}

export async function telechargerDocument(chemin) {
  const { data, error } = await supabase.storage.from(BUCKET_DOCUMENTS).download(chemin)
  if (error) throw error
  return data
}
