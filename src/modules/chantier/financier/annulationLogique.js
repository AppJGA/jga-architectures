// ─── Retour en arrière des suppressions du suivi financier ──────────────────
//
// Demande de l'agence (2026-12-11), comme la flèche du planning : une ligne
// supprimée par erreur se rétablit, telle qu'elle était (même identifiant,
// même place, même devis joint). La pile garde les lignes supprimées pendant
// la séance, la dernière en fin.
//
// Le PDF d'un devis n'est pas effacé tant que sa ligne peut revenir : il ne
// l'est que lorsqu'elle sort de la pile (trop ancienne, ou page quittée).
// Un fichier resté malgré tout est retrouvé par « Nettoyer le stockage »
// (`fichiers_orphelins`, migration 088).

export const TAILLE_PILE = 20

/** La pile après une suppression, et les lignes qui en sortent (les plus anciennes). */
export function empilerSuppression(pile, ligne, taille = TAILLE_PILE) {
  const suite = [...pile, ligne]
  const ecartees = suite.length > taille ? suite.slice(0, suite.length - taille) : []
  return { pile: suite.slice(ecartees.length), ecartees }
}

/** Les fichiers de devis à effacer pour des lignes qui ne reviendront plus. */
export function devisAEffacer(lignes) {
  return lignes.map(l => l.devis_chemin).filter(Boolean)
}

/** Ce que dit le bouton : la dernière suppression, ou rien. */
export function libelleAnnulation(pile) {
  const derniere = pile[pile.length - 1]
  if (!derniere) return null
  return `suppression de « ${derniere.intitule || 'ligne sans intitulé'} »`
}

/**
 * Un rétablissement refusé : la ligne reste dans la pile (on pourra
 * réessayer), sauf si elle ne peut plus revenir — son lot a été supprimé
 * entre-temps (23503), ou elle existe déjà (23505 : rétablie ailleurs).
 */
export function issueRetablissement(error) {
  if (!error) return { retirer: true, message: null }
  if (error.code === '23503') return { retirer: true, message: 'Cette ligne ne peut pas revenir : son lot a été supprimé depuis.' }
  if (error.code === '23505') return { retirer: true, message: null }
  return { retirer: false, message: error.message ?? 'La ligne n’a pas pu être rétablie.' }
}
