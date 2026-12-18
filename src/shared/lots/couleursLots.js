// ─── Couleur d'un lot ────────────────────────────────────────────────────────
//
// `lots.couleur` (migration 008) : la même couleur partout — barres du
// planning de chantier, pastille du lot dans « Entreprises et lots », fond
// des remarques des comptes rendus (demande de l'agence, 2026-12-18).
// Pur, testé (tests/couleurs-lots.test.js).

// Couleurs proposées (celles du planning, qui les proposait déjà)
export const PALETTE_LOTS = [
  '#e47339', '#3b82f6', '#10b981', '#f59e0b',
  '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16',
  '#f97316', '#2A8A4E',
]

// Couleur donnée par la base à un lot créé sans couleur
export const COULEUR_LOT_DEFAUT = '#E05A1E'

/** '#abc' ou '#aabbcc' → [r, g, b] ; null si ce n'est pas une couleur. */
function canaux(hex) {
  const h = String(hex ?? '').trim().replace(/^#/, '')
  const plein = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  if (!/^[0-9a-f]{6}$/i.test(plein)) return null
  return [0, 2, 4].map((i) => parseInt(plein.slice(i, i + 2), 16))
}

/**
 * Première couleur de la palette qu'aucun autre lot n'a encore : un lot
 * créé se distingue d'emblée des autres. Toutes prises : on recommence.
 */
export function couleurLibre(lots = []) {
  const prises = new Set(lots.map((l) => String(l.couleur ?? '').toLowerCase()))
  return PALETTE_LOTS.find((c) => !prises.has(c.toLowerCase())) ?? PALETTE_LOTS[lots.length % PALETTE_LOTS.length]
}

/**
 * Teinte pâle et opaque d'une couleur (mélangée au blanc) : un fond sous du
 * texte, qui reste lisible et ne laisse pas voir le beige de la page comme
 * le ferait une transparence. null si la couleur est illisible.
 */
export function teintePale(hex, part = 0.12) {
  const c = canaux(hex)
  if (!c) return null
  const [r, g, b] = c.map((v) => Math.round(255 - (255 - v) * part))
  return `rgb(${r}, ${g}, ${b})`
}

/** Couleur valide d'un lot, ou null. */
export function couleurDuLot(lot) {
  return lot && canaux(lot.couleur) ? lot.couleur : null
}
