// ─── Documents de l'affaire : règles pures ───────────────────────────────────
//
// Le module « Documents » (ancien « Plans », migration 095) range les plans et
// tous les autres documents d'une affaire dans des dossiers libres. Un seul
// niveau de dossiers, sauf dans « Plans » qui a ses sous-dossiers. Le dossier
// « Plans » n'est pas une ligne : il existe toujours, ne se renomme ni ne se
// supprime. Seuls les plans s'annotent dans les remarques : un plan ne sort
// pas de « Plans », un document n'y entre pas (la base le refuse aussi).
// Testé (tests/documents.test.js).

import { cleNom } from '../planning/importPlanning.js'

/** Identifiant du dossier « Plans » (pas une ligne de la base). */
export const DOSSIER_PLANS = 'plans'

/** 25 Mo par fichier : limite du stockage `documents` (migration 095). */
export const TAILLE_MAX_DOCUMENT = 25 * 1024 * 1024

const parNom = (a, b) => String(a.nom ?? '').localeCompare(String(b.nom ?? ''), 'fr', { numeric: true, sensitivity: 'base' })

/** Trié par nom, « Lot 2 » avant « Lot 10 », sans tenir compte des majuscules. */
export function trierParNom(liste = []) {
  return [...liste].sort(parNom)
}

// Ordre des plans : celui du jeu importé (comme avant les dossiers)
const parOrdre = (a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))

/** Le dossier ouvert : null (racine), DOSSIER_PLANS ou l'id d'un dossier. */
export function dossierDe(dossiers = [], ouvert) {
  if (ouvert == null || ouvert === DOSSIER_PLANS) return null
  return dossiers.find((d) => d.id === ouvert) ?? null
}

/** Le dossier ouvert existe-t-il encore ? (sinon retour à la racine) */
export function dossierValide(dossiers = [], ouvert) {
  return ouvert == null || ouvert === DOSSIER_PLANS || dossiers.some((d) => d.id === ouvert)
}

/** Côté « Plans » : le dossier « Plans » ou l'un de ses sous-dossiers. */
export function estCotePlans(dossiers = [], cible) {
  if (cible === DOSSIER_PLANS) return true
  return !!dossierDe(dossiers, cible)?.dans_plans
}

/**
 * Ce qu'affiche un dossier.
 * @param ouvert null (racine), DOSSIER_PLANS ou l'id d'un dossier
 * @returns { dossiers, plans, documents }
 */
export function contenuDossier({ dossiers = [], plans = [], documents = [] }, ouvert) {
  if (ouvert == null) {
    return {
      dossiers: trierParNom(dossiers.filter((d) => !d.dans_plans)),
      plans: [],
      documents: trierParNom(documents.filter((d) => !d.dossier_id)),
    }
  }
  if (ouvert === DOSSIER_PLANS) {
    return {
      dossiers: trierParNom(dossiers.filter((d) => d.dans_plans)),
      plans: [...plans.filter((p) => !p.dossier_id)].sort(parOrdre),
      documents: [],
    }
  }
  const dossier = dossierDe(dossiers, ouvert)
  if (!dossier) return { dossiers: [], plans: [], documents: [] }
  return dossier.dans_plans
    ? { dossiers: [], plans: [...plans.filter((p) => p.dossier_id === ouvert)].sort(parOrdre), documents: [] }
    : { dossiers: [], plans: [], documents: trierParNom(documents.filter((d) => d.dossier_id === ouvert)) }
}

/** Nombre d'éléments par dossier : Map id → n (« Plans » compte tous les plans). */
export function effectifs({ dossiers = [], plans = [], documents = [] }) {
  const n = new Map(dossiers.map((d) => [d.id, 0]))
  n.set(DOSSIER_PLANS, plans.length)
  for (const p of plans) if (p.dossier_id && n.has(p.dossier_id)) n.set(p.dossier_id, n.get(p.dossier_id) + 1)
  for (const d of documents) if (d.dossier_id && n.has(d.dossier_id)) n.set(d.dossier_id, n.get(d.dossier_id) + 1)
  return n
}

/** Fil d'Ariane : [{ id, nom }], de la racine au dossier ouvert. */
export function filAriane(dossiers = [], ouvert) {
  const fil = [{ id: null, nom: 'Documents' }]
  if (ouvert == null) return fil
  const dossier = dossierDe(dossiers, ouvert)
  if (ouvert === DOSSIER_PLANS || dossier?.dans_plans) fil.push({ id: DOSSIER_PLANS, nom: 'Plans' })
  if (dossier) fil.push({ id: dossier.id, nom: dossier.nom })
  return fil
}

export const MOTIF_PLAN_HORS_PLANS = 'Un plan reste dans « Plans » : c’est ce qui le rend annotable dans les remarques.'
export const MOTIF_DOCUMENT_DANS_PLANS = 'Seuls les plans vont dans « Plans ». Pour annoter ce document, importez-le dans « Plans ».'

/**
 * Peut-on déposer cet élément sur cette cible ?
 * @param element { sorte: 'plan' | 'document' | 'dossier', dossier_id }
 * @param cible null (racine), DOSSIER_PLANS ou l'id d'un dossier
 * @returns { ok: true, dossierId, inchange } ou { ok: false, motif }
 */
export function depot(element, cible, dossiers = []) {
  if (!element || element.sorte === 'dossier') return { ok: false, motif: 'Un dossier ne se range pas dans un autre.' }
  if (cible != null && cible !== DOSSIER_PLANS && !dossierDe(dossiers, cible)) {
    return { ok: false, motif: 'Ce dossier n’existe plus.' }
  }
  const cotePlans = estCotePlans(dossiers, cible)
  if (element.sorte === 'plan' && !cotePlans) return { ok: false, motif: MOTIF_PLAN_HORS_PLANS }
  if (element.sorte === 'document' && cotePlans) return { ok: false, motif: MOTIF_DOCUMENT_DANS_PLANS }
  const dossierId = cible == null || cible === DOSSIER_PLANS ? null : cible
  return { ok: true, dossierId, inchange: (element.dossier_id ?? null) === dossierId }
}

/**
 * Les destinations du menu « Déplacer vers… » d'un élément.
 * @returns [{ cible, nom, actuel }]
 */
export function destinations(element, dossiers = []) {
  const liste = element?.sorte === 'plan'
    ? [{ cible: DOSSIER_PLANS, nom: 'Plans' }, ...trierParNom(dossiers.filter((d) => d.dans_plans)).map((d) => ({ cible: d.id, nom: `Plans › ${d.nom}` }))]
    : [{ cible: null, nom: 'Documents (hors dossier)' }, ...trierParNom(dossiers.filter((d) => !d.dans_plans)).map((d) => ({ cible: d.id, nom: d.nom }))]
  return liste.map((d) => ({ ...d, actuel: depot(element, d.cible, dossiers).inchange === true }))
}

/**
 * Nom d'un dossier : null s'il convient, sinon le motif.
 * @param options { dansPlans, sauf } — `sauf` : le dossier renommé
 */
export function motifNomDossier(nom, dossiers = [], { dansPlans = false, sauf = null } = {}) {
  const cle = cleNom(nom)
  if (!cle) return 'Donnez un nom au dossier.'
  if (!dansPlans && cle === cleNom('Plans')) return '« Plans » est réservé au dossier des plans.'
  const double = dossiers.some((d) => d.id !== sauf && !!d.dans_plans === !!dansPlans && cleNom(d.nom) === cle)
  return double ? 'Un dossier porte déjà ce nom.' : null
}

/** « Fiche produit.pdf » → « Fiche produit » */
export function nomDocumentPropose(nomFichier = '') {
  return String(nomFichier).replace(/\.[^./]+$/, '').trim() || 'Document'
}

/** Extension en minuscules, sans le point (« pdf »), ou ''. */
export function extension(nomFichier = '') {
  const m = /\.([^./]+)$/.exec(String(nomFichier))
  return m ? m[1].toLowerCase() : ''
}

const IMAGES_LISIBLES = ['jpg', 'jpeg', 'png', 'webp', 'gif']

/**
 * Genre d'un document, pour son icône et sa lecture.
 * @returns 'pdf' | 'image' | 'tableur' | 'texte' | 'autre' — seuls pdf et
 *   image se lisent dans l'application (un HEIC ne s'affiche pas partout)
 */
export function genreDocument({ type_mime: mime = '', nom_fichier: nom = '' } = {}) {
  const ext = extension(nom)
  const type = String(mime ?? '').toLowerCase()
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (IMAGES_LISIBLES.includes(ext) || ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) return 'image'
  if (['xls', 'xlsx', 'xlsm', 'csv', 'ods', 'numbers'].includes(ext) || type.includes('spreadsheet') || type.includes('excel')) return 'tableur'
  if (['doc', 'docx', 'odt', 'rtf', 'txt', 'pages'].includes(ext) || type.includes('word') || type.startsWith('text/')) return 'texte'
  return 'autre'
}

export function lisibleDansApp(document) {
  return ['pdf', 'image'].includes(genreDocument(document))
}

/** Motif de refus d'un fichier à envoyer, ou null. */
export function refusFichier(fichier) {
  if (!fichier) return 'Fichier introuvable.'
  if (!fichier.size) return `${fichier.name} est vide.`
  if (fichier.size > TAILLE_MAX_DOCUMENT) return `${fichier.name} dépasse 25 Mo.`
  return null
}

/**
 * Chemin du fichier dans le stockage : premier dossier = l'affaire (règles
 * par affaire), nom lisible sans accents ni caractères refusés par le
 * stockage, extension gardée.
 */
export function cheminDocument(affaireId, id, nomFichier = '') {
  const ext = extension(nomFichier)
  const base = nomDocumentPropose(nomFichier)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80) || 'document'
  return `${affaireId}/documents/${id}-${base}${ext ? `.${ext.replace(/[^a-z0-9]/g, '')}` : ''}`
}

/** Les fichiers à emporter sur l'appareil pour la visite. */
export function cheminsDocumentsAGarder(documents = []) {
  return [...new Set(documents.map((d) => d.chemin).filter(Boolean))]
}

/**
 * Les copies de l'appareil qu'une affaire n'utilise plus (document supprimé
 * ou remplacé) : celles rangées sous son dossier et absentes de la liste.
 */
export function copiesPerimees(affaireId, cheminsGardes = [], cheminsUtiles = []) {
  const utiles = new Set(cheminsUtiles)
  return cheminsGardes.filter((c) => c.startsWith(`${affaireId}/`) && !utiles.has(c))
}
