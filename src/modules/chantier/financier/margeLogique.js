// ─── Marge admissible des plus-values : logique pure ────────────────────────
//
// Demande de l'agence (2026-12-15) : dans un marché public, les travaux
// supplémentaires d'une entreprise ne peuvent dépasser 15 % de son marché
// sans passer en commission de préfecture. La marge vaut pour toute
// l'affaire (migration 090, `affaires.marge_plus_values_pct`) et se compare
// au pourcentage de chaque lot : toutes ses lignes comptées, de toutes
// catégories, rapportées à son marché de base (`delta_pct` du tableau).

export const MARGE_DEFAUT = 15
export const MENTION_PREFECTURE = 'À faire passer en commission de préfecture'

/**
 * La marge de l'affaire, en %, ou null s'il n'y en a pas (marché privé).
 * Sans la migration 090, la colonne manque : la marge d'un marché public.
 */
export function margeAdmissible(affaire) {
  if (!affaire || !('marge_plus_values_pct' in affaire)) return MARGE_DEFAUT
  const v = affaire.marge_plus_values_pct
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** La colonne existe-t-elle ? (sinon la marge ne se modifie pas) */
export const margeModifiable = (affaire) => !!affaire && 'marge_plus_values_pct' in affaire

/** Au-delà, pas à égalité : 15 % pile reste admis. Arrondi au centième. */
export function depasseMarge(pct, marge) {
  if (marge == null || pct == null || !Number.isFinite(Number(pct))) return false
  return Math.round(Number(pct) * 100) > Math.round(Number(marge) * 100)
}

/** Un lot réel, avec un marché, dont les plus-values dépassent la marge. */
export function lotDepasseMarge(lot, marge) {
  return !lot.sansLot && Number(lot.marche_base_ht) > 0 && depasseMarge(lot.delta_pct, marge)
}

export const lotsAuDelaDeLaMarge = (lots, marge) => (lots ?? []).filter(l => lotDepasseMarge(l, marge))

/** « 15 % », « 12,5 % » */
export function libelleMarge(marge) {
  if (marge == null) return 'aucune'
  const t = Number(marge).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')
  return `${t} %`
}

/**
 * Lecture du champ de saisie : vide = pas de limite, sinon un pourcentage
 * entre 0 (exclu) et 100. « 15 », « 12,5 », « 15 % » sont acceptés.
 */
export function lireMargeSaisie(texte) {
  const t = String(texte ?? '').replace(/%/g, '').replace(/\s/g, '').replace(',', '.')
  if (t === '') return { valeur: null, erreur: null }
  if (!/^\d+(\.\d+)?$/.test(t)) return { valeur: null, erreur: 'Indiquez un pourcentage, par exemple 15.' }
  const n = Math.round(Number(t) * 100) / 100
  if (n <= 0 || n > 100) return { valeur: null, erreur: 'La marge doit être comprise entre 0 et 100 %.' }
  return { valeur: n, erreur: null }
}
