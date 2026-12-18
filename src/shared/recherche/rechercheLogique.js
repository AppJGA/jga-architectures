// ─── Recherche dans l'app : trouver un réglage et y aller ───────────────────
//
// La barre du bandeau du haut (`BarreRecherche.jsx`) cherche dans le
// catalogue des réglages et fenêtres (`catalogue.js`). Tout ce qui se décide
// sans écran est ici, pur (tests/recherche-app.test.js) : quelles entrées
// conviennent à la saisie et dans quel ordre, si elles sont permises, et
// l'adresse qui ouvre la page puis la fenêtre (`?ouvrir=<code>`, lue par
// `useOuvertureRecherche` dans la page visée).

import { normaliser } from '../choixAffaireLogique'

export const LIMITE_RESULTATS = 30

/** Texte où chaque mot tapé est cherché : titre, lieu et mots-clés. */
function texteEntree(e) {
  return normaliser([e.titre, e.lieu, ...(e.motsCles ?? [])].join(' '))
}

const motsDe = (texte) => normaliser(texte).split(/[\s'’,.()/›-]+/).filter(Boolean)

/**
 * Note d'une entrée pour la saisie (plus petit = meilleur), `null` si un mot
 * tapé manque. Le titre l'emporte sur les mots-clés : « TVA » met « TVA de
 * l'affaire » avant « Suivi financier » (qui la mentionne en mot-clé).
 */
export function noteEntree(entree, saisie) {
  const mots = normaliser(saisie).split(' ').filter(Boolean)
  if (mots.length === 0) return null
  const tout = texteEntree(entree)
  if (!mots.every((m) => tout.includes(m))) return null
  const titre = normaliser(entree.titre)
  const motsTitre = motsDe(entree.titre)
  const motsCles = (entree.motsCles ?? []).flatMap(motsDe)
  const premier = mots[0]
  if (titre.startsWith(premier)) return 0
  if (motsTitre.some((m) => m.startsWith(premier))) return 1
  if (titre.includes(premier)) return 2
  if (motsCles.some((m) => m.startsWith(premier))) return 3
  return 4
}

/**
 * Une entrée est-elle visible pour ce compte, et permise ?
 * @param contexte { portee: 'portail'|'affaire', estAgence, canEdit,
 *   peutModifierFiche, acces: { gestion, facturation, outils, admin } }
 * @returns null (cachée) ou { permise, raison }
 */
export function etatEntree(entree, contexte) {
  if ((entree.portee ?? 'affaire') !== contexte.portee) return null
  // Un intervenant extérieur ne voit que les visites (migration 050) : le
  // reste lui est fermé, autant ne pas le montrer
  if (!contexte.estAgence && !entree.exterieur) return null
  if (entree.acces && contexte.acces?.[entree.acces] !== true) return null
  if (entree.exige && !contexte.canEdit) {
    return { permise: false, raison: 'Lecture seule : vous ne faites pas partie des collaborateurs de cette affaire' }
  }
  if (entree.exige === 'fiche' && !contexte.peutModifierFiche) {
    return { permise: false, raison: 'Réservé au responsable de l’affaire' }
  }
  return { permise: true, raison: null }
}

/**
 * Entrées qui conviennent à la saisie, les meilleures d'abord. À note égale,
 * celles de la période en cours de l'affaire (étude ou chantier) passent
 * devant, puis l'ordre du catalogue. Saisie vide : rien.
 * @returns [{ entree, permise, raison }]
 */
export function chercherEntrees(catalogue, saisie, contexte, limite = LIMITE_RESULTATS) {
  const notees = []
  catalogue.forEach((entree, rang) => {
    const etat = etatEntree(entree, contexte)
    if (!etat) return
    const note = noteEntree(entree, saisie)
    if (note == null) return
    const autrePeriode = entree.periode && contexte.periode && entree.periode !== contexte.periode ? 1 : 0
    notees.push({ entree, ...etat, cle: [note, autrePeriode, rang] })
  })
  notees.sort((a, b) => a.cle[0] - b.cle[0] || a.cle[1] - b.cle[1] || a.cle[2] - b.cle[2])
  return notees.slice(0, limite).map((r) => ({ entree: r.entree, permise: r.permise, raison: r.raison }))
}

/**
 * Adresse d'une entrée : la page (portail, vue d'ensemble de l'affaire ou
 * module), puis `ouvrir`, `champ` et les paramètres propres à l'entrée
 * (onglet, vue…).
 */
export function adresseEntree(entree, affaireId) {
  let chemin
  if (entree.chemin) chemin = entree.chemin
  else if ((entree.portee ?? 'affaire') === 'portail') chemin = '/dashboard'
  else chemin = `/affaires/${affaireId}${entree.module ? `/${entree.module}` : ''}`
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(entree.params ?? {})) p.set(k, v)
  if (entree.ouvrir) p.set('ouvrir', entree.ouvrir)
  if (entree.champ) p.set('champ', entree.champ)
  const q = p.toString()
  return q ? `${chemin}?${q}` : chemin
}

/** Le bandeau montre la barre au portail et dans une affaire. */
export function porteeDeLAdresse(pathname) {
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) return 'portail'
  const m = /^\/affaires\/([^/]+)/.exec(pathname)
  if (m) return 'affaire'
  return null
}

/** Identifiant de l'affaire d'après l'adresse, sinon null. */
export function affaireDeLAdresse(pathname) {
  return /^\/affaires\/([^/]+)/.exec(pathname)?.[1] ?? null
}

/**
 * Paramètres qui restent quand la page a traité la demande : `ouvrir` et
 * `champ` retirés (sinon un rechargement rouvrirait la fenêtre).
 */
export function sansDemande(params) {
  const suite = new URLSearchParams(params)
  suite.delete('ouvrir')
  suite.delete('champ')
  return suite
}
