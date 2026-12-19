// ─── Détail des plus et moins-values d'un devis : logique pure ──────────────
//
// Demande de l'agence (2026-12-19, migration 099) : un devis se subdivise en
// postes, chacun avec son intitulé et son montant ; son total se calcule.
// Facultatif. `lignes_financieres.detail` et `ftm.detail` (jsonb) :
//   [{ intitule, montant_ht (signé), categorie | null }]
// Une catégorie nulle est celle du devis : elle la suit s'il en change.
// `montant_ht` et `moins_value_ht` de la ligne restent écrits avec le détail —
// situations, marge et tuiles lisent la ligne sans connaître les postes.

import { CATEGORIES_FINANCIER } from './categoriesFinancier'

const auCentime = (x) => Math.round(x * 100) / 100

/** Plus-values, moins-values (négatif) et net des postes. */
export function totauxDetail(postes) {
  let plus = 0
  let moins = 0
  for (const p of postes ?? []) {
    const v = Number(p.montant_ht) || 0
    if (v > 0) plus += v
    else moins += v
  }
  return { plus: auCentime(plus), moins: auCentime(moins), net: auCentime(plus + moins) }
}

// Les postes d'une ligne, catégorie résolue ; [] sans détail. Un détail qui
// ne tombe plus sur le montant de la ligne (montant réécrit par un onglet
// d'avant la 099) est ignoré : le montant de la ligne fait foi, sinon les
// totaux par catégorie ne feraient plus le total du lot.
export function detailLigne(ligne) {
  if (!Array.isArray(ligne?.detail) || ligne.detail.length === 0) return []
  const postes = ligne.detail.map(p => ({
    intitule: String(p?.intitule ?? ''),
    montant_ht: Number(p?.montant_ht) || 0,
    categorie: CATEGORIES_FINANCIER.includes(p?.categorie) ? p.categorie : ligne.categorie,
  }))
  return totauxDetail(postes).net === auCentime(Number(ligne.montant_ht) || 0) ? postes : []
}

// ─── Saisie ─────────────────────────────────────────────────────────────────

let compteur = 0
/** Un poste de la fenêtre : montant sans signe, son sens à part. */
export const posteVide = (champs = {}) => ({ cle: `p${++compteur}`, intitule: '', sens: 'plus', montant: '', categorie: null, ...champs })

/** Les postes enregistrés, prêts à être modifiés. */
export function saisieDepuisDetail(ligne) {
  if (detailLigne(ligne).length === 0) return []
  return ligne.detail.map(p => posteVide({
    intitule: String(p.intitule ?? ''),
    sens: Number(p.montant_ht) < 0 ? 'moins' : 'plus',
    montant: String(Math.abs(Number(p.montant_ht) || 0)),
    categorie: CATEGORIES_FINANCIER.includes(p.categorie) ? p.categorie : null,
  }))
}

// Commencer un détail ne perd pas ce qui était déjà saisi : un poste par part
export function postesDepuisMontants(plus, moins) {
  const p = Math.abs(Number(plus) || 0)
  const m = Math.abs(Number(moins) || 0)
  const postes = [
    p ? posteVide({ montant: String(p) }) : null,
    m ? posteVide({ sens: 'moins', montant: String(m) }) : null,
  ].filter(Boolean)
  return postes.length ? postes : [posteVide()]
}

const sansTexte = (v) => String(v ?? '').trim() === ''

/**
 * Ce que vaut la saisie : les postes à enregistrer, leurs totaux, et ce qui
 * empêche d'enregistrer. Un poste entièrement vide est ignoré.
 */
export function lireSaisieDetail(saisie, categorieDevis) {
  const remplis = (saisie ?? []).filter(p => !sansTexte(p.intitule) || !sansTexte(p.montant))
  const detail = remplis.map(p => {
    const m = Math.abs(Number(p.montant) || 0)
    return {
      intitule: String(p.intitule).trim(),
      montant_ht: auCentime(p.sens === 'moins' ? -m : m),
      categorie: p.categorie && p.categorie !== categorieDevis ? p.categorie : null,
    }
  })
  let erreur = null
  if (remplis.length === 0) erreur = 'Saisissez au moins un poste, ou revenez à un montant global.'
  else if (remplis.some(p => sansTexte(p.montant))) erreur = 'Un poste n’a pas de montant.'
  else if (remplis.some(p => sansTexte(p.intitule))) erreur = 'Un poste n’a pas d’intitulé.'
  return { detail, totaux: totauxDetail(detail), erreur }
}

// ─── Base sans la migration 099 ─────────────────────────────────────────────

export const erreurSansDetail = (error) => !!error
  && ['PGRST204', '42703'].includes(error.code)
  && /\bdetail\b/.test(String(error.message ?? ''))
export const MESSAGE_SANS_099 = 'Pour détailler les plus et moins-values d’un devis, la base doit recevoir la migration 099.'
