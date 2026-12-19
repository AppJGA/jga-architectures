// ─── Catégories, statuts et couleurs du suivi financier du chantier ─────────
//
// Seul endroit des teintes : écran, PDF et Excel les lisent ici, pour qu'un
// montant ait partout la même couleur (demande de l'agence, 2026-12-19).
// Deux codes à ne pas mélanger : le **fond** d'une case dit la catégorie, le
// **texte** dit le sens (rouge gras : plus-value, vert gras : moins-value).
// L'orange reste réservé au dépassement de la marge admissible.
//
// `court` : la mention écrite à côté du montant quand les trois catégories
// partagent une colonne — le tableau reste lisible en noir et blanc.

export const CATEGORIES = {
  aleas:          { label: 'Aléa chantier',   entete: 'Aléas',      court: 'aléa', fond: '#FBF0CF', texte: '#7A5A0A', emoji: '🔶' },
  adaptation_moe: { label: 'Adapt./Err. MOE', entete: 'Adapt. MOE', court: 'MOE',  fond: '#DDEAF8', texte: '#28588C', emoji: '🔧' },
  demande_mo:     { label: 'Demande MO',      entete: 'Dem. MO',    court: 'MO',   fond: '#EADFF5', texte: '#67418F', emoji: '👤' },
}

/** Les trois catégories, dans l'ordre des colonnes. */
export const CATEGORIES_FINANCIER = Object.keys(CATEGORIES)

export const ROUGE_PLUS = '#C1201A'
export const VERT_MOINS = '#1C7A40'
export const couleurSens = (v) => (v > 0 ? ROUGE_PLUS : v < 0 ? VERT_MOINS : '#9C9591')

// Du plus avancé au moins avancé : vert plein (signé), vert cerné (validé, à
// signer), ambre plein (à valider). « Validé » et « en attente » étaient deux
// orangés voisins : on ne voyait pas ce qui restait à faire.
export const STATUTS = {
  avenant_signe: { label: 'Avenant signé', bg: '#2A8A4E', color: '#FFFFFF', bord: '#2A8A4E' },
  devis_valide:  { label: 'Devis validé',  bg: '#E3F3E8', color: '#1F6E3C', bord: '#2A8A4E' },
  en_attente:    { label: 'En attente',    bg: '#F7B733', color: '#4A2F00', bord: '#F7B733' },
  refuse:        { label: 'Refusé',        bg: '#ECE9E4', color: '#7D756F', bord: '#ECE9E4' },
}
