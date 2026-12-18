// ─── Liste des affaires de Notion (base « Atelier ETUDE & CHANTIER ») ────────
//
// Demande de l'agence (2026-12-18) : la gestion d'agence liste toutes les
// affaires de Notion, même celles qui n'existent pas encore dans le portail,
// et une affaire créée dans le portail se rattache à sa fiche Notion au lieu
// d'en faire un doublon. Une affaire du portail se reconnaît à sa fiche par
// `affaires.notion_page_id` (migration 097), à défaut par les 4 chiffres de
// son numéro — la règle des échéances (codesAffaire.js).
//
// Partagé par le passeur (api/notion.js), l'écran et les tests
// (tests/affaires-notion.test.js) : imports avec extension.

import { numeroAffaire } from './codesAffaire.js'
import { normaliser } from '../choixAffaireLogique.js'

// Colonnes de la base des affaires : la structure de Notion ne change pas
export const ATELIER = {
  reference: 'Référence', moa: "Maitre d'Ouvrage", phase: 'Phase', statut: 'Statut',
  associe: 'Associé Resp.', collaborateur: 'Collaborateur', fin: 'Date de fin',
}

const texte = (prop) => (prop?.title ?? prop?.rich_text ?? []).map((t) => t.plain_text ?? '').join('').trim()
const options = (prop) => (prop?.multi_select ?? []).map((o) => o?.name).filter(Boolean)
const relations = (prop) => (prop?.relation ?? []).map((r) => r.id)

export function ficheAffaireDepuisPage(page) {
  const p = page?.properties ?? {}
  const reference = texte(p[ATELIER.reference])
  return {
    id: page.id, url: page.url ?? null, reference, numero: numeroAffaire(reference),
    moa: texte(p[ATELIER.moa]) || null, phases: options(p[ATELIER.phase]), statuts: options(p[ATELIER.statut]),
    associes: relations(p[ATELIER.associe]), collaborateurs: relations(p[ATELIER.collaborateur]),
    fin: p[ATELIER.fin]?.date?.start ?? null, modifieLe: page.last_edited_time ?? null,
  }
}

/** « 2618 - LVV » → « LVV », « 2503 PLAINE TONIQUE » → « PLAINE TONIQUE ». */
export function suffixeReference(reference) {
  return String(reference ?? '').replace(/^\s*\d{4}(?!\d)\s*[-–—:]?\s*/, '').trim()
}

const lettresMajuscules = (t) => normaliser(t).replace(/[^a-z]/g, '').toUpperCase()

/**
 * Code du portail (« 2024-ABC ») tiré d'une référence Notion : les trois
 * premières lettres après le numéro — l'agence écrit « 2230 - MAGenta »,
 * majuscules d'abord. Sans numéro, rien : le code se tape.
 */
export function codeDepuisReference(reference) {
  const numero = numeroAffaire(reference)
  if (!numero) return ''
  return `${numero}-${lettresMajuscules(suffixeReference(reference)).slice(0, 3)}`
}

/** Le nom seulement s'il dit plus que le sigle (« LVV » n'est pas un nom). */
export function nomDepuisReference(reference) {
  const suffixe = suffixeReference(reference)
  return lettresMajuscules(suffixe).length > 3 ? suffixe : ''
}

// Phases de Notion (cochées à plusieurs) → phase du portail : la plus avancée
const RANG_PHASE = [
  ['esq', ['Concours', 'Faisabilité', 'DIA', 'ESQ']],
  ['avp', ['AVP', 'APS', 'APD', 'PC', 'PA', 'DP']],
  ['pro', ['PRO', 'PDV', 'EXE1']],
  ['dce', ['DCE', 'RAO', 'CAO', 'ACT']],
  ['chantier', ['EXE2', 'VISA', 'DET Prépa', 'DET', 'OPC', 'AOR', 'DOE']],
  ['livree', ['GPA', 'Terminé', 'Soldé']],
]

export function phaseDepuisNotion(phases) {
  let rang = -1
  for (const nom of phases ?? []) {
    const i = RANG_PHASE.findIndex(([, noms]) => noms.includes(nom))
    if (i > rang) rang = i
  }
  return rang < 0 ? 'esq' : RANG_PHASE[rang][0]
}

/** Ce qu'une fiche Notion remplit dans « Nouvelle affaire » (rien de vide). */
export function valeursDepuisNotion(fiche) {
  const valeurs = { notion_page_id: fiche.id, phase: phaseDepuisNotion(fiche.phases) }
  const code = codeDepuisReference(fiche.reference)
  if (code) valeurs.code_affaire = code
  const nom = nomDepuisReference(fiche.reference)
  if (nom) valeurs.nom = nom
  if (fiche.moa) valeurs.moa_nom = fiche.moa
  return valeurs
}

/** Référence d'une fiche créée par le portail, au format de l'agence : « 2634 - ABC ». */
export function referenceDepuisCode(code) {
  const t = String(code ?? '').trim()
  const numero = numeroAffaire(t)
  if (!numero) return t
  const reste = t.replace(numero, '').replace(/^[\s\-–]+/, '').trim()
  return reste ? `${numero} - ${reste}` : numero
}

export const memePage = (a, b) => !!a && !!b && String(a).replace(/-/g, '').toLowerCase() === String(b).replace(/-/g, '').toLowerCase()

const numeroDe = (affaire) => numeroAffaire(affaire?.code_affaire)

/** L'affaire du portail d'une fiche : liée par sa page d'abord, sinon même numéro (et pas liée ailleurs). */
function affaireDeFiche(fiche, affaires) {
  return affaires.find((a) => memePage(a.notion_page_id, fiche.id))
    ?? (fiche.numero ? affaires.find((a) => !a.notion_page_id && numeroDe(a) === fiche.numero) : undefined)
    ?? null
}

/**
 * Une ligne par fiche Notion (`portail` ou `notion`), puis une par affaire du
 * portail sans fiche (`portail-seul`). Numéros les plus récents d'abord.
 */
export function rapprocherAffaires(fiches = [], affaires = []) {
  const reliees = new Set()
  const lignes = fiches.map((fiche) => {
    const affaire = affaireDeFiche(fiche, affaires)
    if (affaire) reliees.add(affaire.id)
    return { cle: `n:${fiche.id}`, fiche, affaire, etat: affaire ? 'portail' : 'notion', numero: fiche.numero }
  })
  for (const affaire of affaires) {
    if (reliees.has(affaire.id)) continue
    lignes.push({ cle: `a:${affaire.id}`, fiche: null, affaire, etat: 'portail-seul', numero: numeroDe(affaire) })
  }
  return lignes.sort((a, b) => (b.numero ?? '').localeCompare(a.numero ?? '')
    || (a.fiche?.reference ?? a.affaire?.code_affaire ?? '').localeCompare(b.fiche?.reference ?? b.affaire?.code_affaire ?? ''))
}

export const FILTRES = [
  { id: 'toutes', libelle: 'Toutes' },
  { id: 'notion', libelle: 'Pas encore dans le portail' },
  { id: 'portail', libelle: 'Dans le portail' },
  { id: 'portail-seul', libelle: 'Absentes de Notion' },
]

const champsRecherche = (l) => [l.fiche?.reference, l.fiche?.moa, l.affaire?.code_affaire, l.affaire?.nom, l.affaire?.moa_nom]

/** Filtre de la liste, puis chaque mot tapé dans la référence, le code, le nom ou le maître d'ouvrage. */
export function filtrerLignes(lignes, filtre = 'toutes', saisie = '') {
  const mots = normaliser(saisie).split(' ').filter(Boolean)
  return lignes.filter((l) => (filtre === 'toutes' || l.etat === filtre)
    && mots.every((m) => champsRecherche(l).some((c) => normaliser(c).includes(m))))
}

export const comptesParFiltre = (lignes) => Object.fromEntries(FILTRES.map((f) => [f.id, filtrerLignes(lignes, f.id).length]))

/** Fiches proposées à « Nouvelle affaire » : celles qui ne sont pas encore dans le portail. */
export function fichesDisponibles(fiches, affaires, saisie = '') {
  return filtrerLignes(rapprocherAffaires(fiches, affaires), 'notion', saisie).map((l) => l.fiche)
}

/**
 * Ce que le code tapé dans « Nouvelle affaire » rencontre :
 * - `doublon` : une affaire du portail porte déjà ce numéro (ou cette fiche) — création refusée ;
 * - `fiche` : la fiche Notion de l'affaire (choisie, sinon même numéro) — rattachement ;
 * - `creerFiche` : Notion lu en entier et aucune fiche : le portail la crée.
 */
export function correspondanceCreation({ code, choisie = null, fiches = null, affaires = [] }) {
  const numero = numeroAffaire(code)
  const doublon = affaires.find((a) => (choisie && memePage(a.notion_page_id, choisie.id)) || (numero && numeroDe(a) === numero)) ?? null
  const fiche = choisie ?? (numero && fiches ? fiches.find((f) => f.numero === numero) ?? null : null)
  return { numero, doublon, fiche, creerFiche: !!numero && Array.isArray(fiches) && !fiche }
}

// ─── Création d'une fiche (passeur) ─────────────────────────────────────────

const ID_PAGE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i
export const pageValide = (id) => typeof id === 'string' && ID_PAGE.test(id)

export function creationFicheValide(demande) {
  if (!demande || typeof demande !== 'object') return false
  const { reference, moa } = demande
  if (typeof reference !== 'string' || !reference.trim() || reference.length > 200 || !numeroAffaire(reference)) return false
  return moa == null || (typeof moa === 'string' && moa.length <= 500)
}

export function proprietesNouvelleFiche({ reference, moa }) {
  return {
    [ATELIER.reference]: { title: [{ type: 'text', text: { content: reference.trim() } }] },
    ...(moa?.trim() ? { [ATELIER.moa]: { rich_text: [{ type: 'text', text: { content: moa.trim() } }] } } : {}),
  }
}
