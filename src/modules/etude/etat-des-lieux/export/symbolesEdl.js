// ─── Symboles usuels de l'état des lieux ─────────────────────────────────────
//
// Un dessin par type d'élément de `calquesEdl.js` (conception § 3), défini une
// seule fois : l'export DXF en fait des blocs, l'écran du SVG, le rapport un
// dessin sur canevas. Pur, testé (tests/etat-des-lieux-export.test.js).
//
// Primitives en mètres autour du point d'insertion, y vers le haut (repère du
// plan d'origine). Seules les sortes que le DXF R12 sait écrire sans
// conversion : LINE, POLYLINE, CIRCLE, ARC, TEXT — une ellipse ou un arrondi
// devient donc une polyligne.
//   { ligne: [[x, y], [x, y]] }
//   { polyligne: [[x, y]…], ferme }
//   { cercle: [cx, cy, r], plein? }          plein : disque rempli (le DXF R12,
//                                            sans remplissage, l'écrit en
//                                            cercles concentriques serrés)
//   { arc: [cx, cy, r, debutDeg, finDeg] }   sens trigonométrique, comme le DXF
//   { texte: 'T', pos: [x, y], hauteur }     pos = milieu du texte (centré)
//
// Convention (2026-11-19) : le DOS d'un symbole — le côté contre le mur — est
// du côté −y local, et +y regarde l'intérieur de la pièce. `orientationElement`
// tourne ainsi un type mural (`TYPES_MURAUX`) contre son mur le plus proche ;
// tout nouveau symbole mural se dessine dans ce sens.
//
// Les appareils (plomberie, chauffage) sont à leur taille réelle vus de
// dessus : posés dans une pièce, ils se comparent au plan. De même la
// réglette, la goulotte et la baie de brassage, dont la longueur compte.
// Les autres symboles ont une taille fixe d'environ 0,30 m — 3 mm au 1/100,
// 6 mm au 1/50 — selon l'usage des plans français (NF C 15-100 pour
// l'électricité) et la légende de l'agence. Chaque dessin reste de quelques
// traits : il est répété des centaines de fois dans un DXF et relu par
// l'agence.

import { CALQUES } from '../calquesEdl.js'

const arrondi = (v) => Math.round(v * 10000) / 10000 || 0

const ligne = (a, b) => ({ ligne: [a, b] })
const polyligne = (points, ferme = false) => ({ polyligne: points.map(([x, y]) => [arrondi(x), arrondi(y)]), ferme })
const rect = (x0, y0, x1, y1) => polyligne([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true)
const cercle = (cx, cy, r, { plein = false } = {}) => (plein ? { cercle: [cx, cy, r], plein: true } : { cercle: [cx, cy, r] })
const arc = (cx, cy, r, debut, fin) => ({ arc: [cx, cy, r, debut, fin] })
const texte = (t, pos, hauteur) => ({ texte: t, pos, hauteur })

const rad = (deg) => (deg * Math.PI) / 180

// Ovale en polyligne (pas d'ELLIPSE en R12) ; 32 côtés suffisent à l'œil
function ovale(cx, cy, rx, ry, n = 32) {
  const pts = []
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return polyligne(pts, true)
}

// Rectangle aux angles arrondis (bacs, cuvettes), en polyligne
function rectArrondi(x0, y0, x1, y1, r, pas = 4) {
  const coins = [
    [x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180],
  ]
  const pts = []
  for (const [cx, cy, depart] of coins) {
    for (let i = 0; i <= pas; i++) {
      const a = rad(depart + (90 * i) / pas)
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return polyligne(pts, true)
}

// Hachures à 45° coupées au rectangle : quelques traits, pas un motif
function hachures(x0, y0, x1, y1, pas) {
  const traits = []
  for (let c = y0 - x1 + pas; c < y1 - x0 - 1e-9; c += pas) {
    const xa = Math.max(x0, y0 - c)
    const xb = Math.min(x1, y1 - c)
    if (xb - xa > 1e-6) traits.push(ligne([arrondi(xa), arrondi(xa + c)], [arrondi(xb), arrondi(xb + c)]))
  }
  return traits
}

// Goutte : pointe en haut, fond en arc ; les deux côtés sont tangents à l'arc
// (pointe à 2 r du centre → tangentes à 30° et 150°)
function goutte(cx, cy, r) {
  const pointe = [cx, arrondi(cy + 2 * r)]
  const cote = (deg) => [arrondi(cx + r * Math.cos(rad(deg))), arrondi(cy + r * Math.sin(rad(deg)))]
  return [arc(cx, cy, r, 150, 30), ligne(pointe, cote(150)), ligne(pointe, cote(30))]
}

// Triangle équilatéral pointe en haut, centre de gravité à l'origine
function triangle(cote) {
  const h = (cote * Math.sqrt(3)) / 2
  return polyligne([[-cote / 2, -h / 3], [cote / 2, -h / 3], [0, (2 * h) / 3]], true)
}

// Interrupteur : cercle et trait incliné à 45° terminé par un trait
// perpendiculaire (simple allumage)
function interrupteur() {
  const r = 0.05
  const u = [Math.SQRT1_2, Math.SQRT1_2]
  const depart = [arrondi(r * u[0]), arrondi(r * u[1])]
  const bout = [arrondi(0.21 * u[0]), arrondi(0.21 * u[1])]
  const talon = [arrondi(bout[0] - 0.05 * u[1]), arrondi(bout[1] + 0.05 * u[0])]
  return [cercle(0, 0, r), ligne(depart, bout), ligne(bout, talon)]
}

// Étoile à huit branches (dégradation) : polyligne fermée en dents
function etoile(rExt, rInt, branches = 8) {
  const pts = []
  for (let i = 0; i < branches * 2; i++) {
    const r = i % 2 ? rInt : rExt
    const a = rad(90 + (180 * i) / branches)
    pts.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return polyligne(pts, true)
}

const reelle = (primitives) => ({ taille: 'reelle', primitives })
const fixe = (primitives) => ({ taille: 'fixe', primitives })

export const SYMBOLES = {
  // ── Plomberie : appareils à leur taille réelle, robinet côté mur (−y) ──
  lavabo: reelle([
    rectArrondi(-0.30, -0.225, 0.30, 0.225, 0.06),
    ovale(0, 0.03, 0.235, 0.15),
    cercle(0, 0.03, 0.02),
    ligne([0, -0.225], [0, -0.15]),
  ]),
  evier: reelle([
    rect(-0.60, -0.30, 0.60, 0.30),
    rectArrondi(-0.55, -0.19, -0.04, 0.25, 0.05),
    rectArrondi(0.04, -0.19, 0.55, 0.25, 0.05),
    cercle(-0.295, 0.03, 0.025),
    cercle(0.295, 0.03, 0.025),
    cercle(0, -0.245, 0.02),
  ]),
  baignoire: reelle([
    rect(-0.85, -0.35, 0.85, 0.35),
    rectArrondi(-0.79, -0.29, 0.79, 0.29, 0.18),
    cercle(0.64, 0, 0.03),
  ]),
  douche: reelle([
    rect(-0.45, -0.45, 0.45, 0.45),
    rect(-0.41, -0.41, 0.41, 0.41),
    ligne([-0.41, -0.41], [0.41, 0.41]),
    ligne([-0.41, 0.41], [0.41, -0.41]),
    cercle(0, 0, 0.04),
  ]),
  // Réservoir contre le mur (−y), cuvette vers la pièce
  wc: reelle([
    rect(-0.20, -0.325, 0.20, -0.145),
    ovale(0, 0.09, 0.175, 0.235),
    ovale(0, 0.11, 0.105, 0.15),
  ]),
  'ballon-eau-chaude': reelle([
    cercle(0, 0, 0.275),
    texte('ECS', [0, 0], 0.10),
  ]),

  // ── Électricité : légende de l'agence, usage NF C 15-100 ──
  interrupteur: fixe(interrupteur()),
  // Prise 2P+T : demi-cercle côté pièce (+y), trait vers le mur (−y), trait
  // tangent au sommet de l'arc pour la terre
  prise: fixe([
    arc(0, 0, 0.09, 0, 180),
    ligne([-0.09, 0], [0.09, 0]),
    ligne([0, 0], [0, -0.10]),
    ligne([-0.09, 0.09], [0.09, 0.09]),
  ]),
  rj45: fixe([
    rect(-0.12, -0.07, 0.12, 0.07),
    texte('RJ', [0, 0], 0.08),
  ]),
  // Plafonnier : cercle barré d'une croix
  luminaire: fixe([
    cercle(0, 0, 0.10),
    ligne([-0.0707, -0.0707], [0.0707, 0.0707]),
    ligne([-0.0707, 0.0707], [0.0707, -0.0707]),
  ]),
  // Applique : le plafonnier, et un petit trait jusqu'au mur (−y)
  applique: fixe([
    cercle(0, 0, 0.09),
    ligne([-0.0636, -0.0636], [0.0636, 0.0636]),
    ligne([-0.0636, 0.0636], [0.0636, -0.0636]),
    ligne([0, -0.09], [0, -0.17]),
  ]),
  dalle: fixe([
    rect(-0.15, -0.15, 0.15, 0.15),
    ligne([-0.15, -0.15], [0.15, 0.15]),
    ligne([-0.15, 0.15], [0.15, -0.15]),
  ]),
  // Réglette et goulotte à leur longueur réelle : elles se mesurent sur le plan
  reglette: reelle([
    rect(-0.45, -0.075, 0.45, 0.075),
    ligne([-0.45, -0.075], [0.45, 0.075]),
    ligne([-0.45, 0.075], [0.45, -0.075]),
  ]),
  goulotte: reelle([
    ligne([-0.45, -0.03], [0.45, -0.03]),
    ligne([-0.45, 0.03], [0.45, 0.03]),
  ]),
  'tableau-electrique': fixe([
    rect(-0.15, -0.075, 0.15, 0.075),
    ...hachures(-0.15, -0.075, 0.15, 0.075, 0.05),
  ]),
  // Baie de 600 × 600, sa taille courante
  'baie-brassage': reelle([
    rect(-0.30, -0.30, 0.30, 0.30),
    ...hachures(-0.30, -0.30, 0.30, 0.30, 0.10),
  ]),

  // ── Chauffage ──
  radiateur: reelle([
    rect(-0.40, -0.05, 0.40, 0.05),
    ...[-0.32, -0.24, -0.16, -0.08, 0, 0.08, 0.16, 0.24, 0.32].map((x) => ligne([x, -0.05], [x, 0.05])),
  ]),
  chaudiere: reelle([
    rect(-0.225, -0.175, 0.225, 0.175),
    texte('CH', [0, 0], 0.10),
  ]),
  thermostat: fixe([
    cercle(0, 0, 0.11),
    texte('T', [0, 0], 0.10),
  ]),

  // ── Ventilation ──
  'bouche-vmc': fixe([
    cercle(0, 0, 0.11),
    ligne([0, -0.075], [0, 0.075]),
    polyligne([[-0.04, 0.035], [0, 0.075], [0.04, 0.035]]),
  ]),
  // Entrée d'air : fente posée contre le mur (−y, souvent sur la menuiserie)
  // et flèche de l'air qui entre dans la pièce (+y)
  'entree-air': fixe([
    rect(-0.14, -0.06, 0.14, -0.02),
    ligne([0, -0.02], [0, 0.12]),
    polyligne([[-0.045, 0.075], [0, 0.12], [0.045, 0.075]]),
  ]),
  grille: fixe([
    rect(-0.15, -0.05, 0.15, 0.05),
    ...[-0.10, -0.05, 0, 0.05, 0.10].map((x) => ligne([x, -0.05], [x, 0.05])),
  ]),
  conduit: fixe([
    cercle(0, 0, 0.12),
    cercle(0, 0, 0.08),
  ]),

  // ── Menuiseries ──
  // Fenêtre : tableaux de l'ouverture et double trait du vitrage
  fenetre: fixe([
    ligne([-0.15, -0.05], [-0.15, 0.05]),
    ligne([0.15, -0.05], [0.15, 0.05]),
    ligne([-0.15, -0.015], [0.15, -0.015]),
    ligne([-0.15, 0.015], [0.15, 0.015]),
  ]),
  // Porte : ouverture sur y = 0, vantail ouvert et son arc de débattement
  porte: fixe([
    ligne([-0.15, -0.04], [-0.15, 0]),
    ligne([0.15, -0.04], [0.15, 0]),
    ligne([-0.15, 0], [-0.15, 0.30]),
    arc(-0.15, 0, 0.30, 0, 90),
  ]),
  placard: fixe([
    rect(-0.15, -0.10, 0.15, 0.10),
    ligne([-0.15, -0.10], [0.15, 0.10]),
    ligne([-0.15, 0.10], [0.15, -0.10]),
  ]),

  // ── Occultations ──
  // Volet : trait épais pointillé — des tirets pleins, l'épaisseur se
  // dessinant faute de largeur de trait en R12
  volet: fixe([-0.15, -0.085, -0.02, 0.045, 0.11].map((x) => rect(x, -0.0125, x + 0.04, 0.0125))),
  store: fixe([
    ligne([-0.15, 0.07], [0.15, 0.07]),
    polyligne([[-0.15, 0], [-0.10, -0.04], [-0.05, 0.04], [0, -0.04], [0.05, 0.04], [0.10, -0.04], [0.15, 0]]),
  ]),

  // ── Compteurs ──
  'compteur-eau': fixe([cercle(0, 0, 0.12), texte('E', [0, 0], 0.10)]),
  'compteur-gaz': fixe([cercle(0, 0, 0.12), texte('G', [0, 0], 0.10)]),
  'compteur-electricite': fixe([cercle(0, 0, 0.12), texte('EL', [0, 0], 0.09)]),

  // ── Sécurité ──
  // Rond à point central plein, comme la légende de l'agence
  'detecteur-fumee': fixe([cercle(0, 0, 0.12), cercle(0, 0, 0.045, { plein: true })]),
  'eclairage-secours': fixe([rect(-0.15, -0.07, 0.15, 0.07), texte('BAES', [0, 0], 0.06)]),
  extincteur: fixe([triangle(0.30), texte('EX', [0, -0.025], 0.06)]),

  // ── Désordres ──
  fissure: fixe([
    polyligne([[-0.15, -0.06], [-0.07, 0.02], [-0.03, -0.03], [0.04, 0.05], [0.08, 0], [0.15, 0.07]]),
  ]),
  humidite: fixe([
    ...goutte(0, -0.07, 0.06),
    ...goutte(-0.10, 0.01, 0.04),
    ...goutte(0.10, -0.01, 0.04),
  ]),
  degradation: fixe([etoile(0.15, 0.06)]),
  // Point d'exclamation en traits : il se lit sans dépendre d'une police
  'materiau-suspect': fixe([
    triangle(0.30),
    ligne([0, -0.015], [0, 0.085]),
    cercle(0, -0.045, 0.012),
  ]),
}

// ─── Boîte et taille ────────────────────────────────────────────────────────

// Largeur estimée d'un caractère, en part de la hauteur du texte : un peu
// large, pour qu'un texte ne déborde jamais de la boîte annoncée
export const LARGEUR_CARACTERE = 0.65

// Largeur estimée d'une ligne de texte (mètres) : la seule estimation, pour
// les boîtes des symboles comme pour les cadres et libellés de l'export
export const largeurTexte = (texte, hauteur) => String(texte).length * LARGEUR_CARACTERE * hauteur

const AXES = [0, 90, 180, 270]

// L'angle `a` est-il parcouru par un arc trigonométrique de `debut` à `fin` ?
function dansArc(a, debut, fin) {
  const n = (v) => ((v % 360) + 360) % 360
  const etendue = n(fin - debut) || 360
  return n(a - debut) <= etendue
}

function pointsPrimitive(p) {
  if (p.ligne) return p.ligne
  if (p.polyligne) return p.polyligne
  if (p.cercle) {
    const [cx, cy, r] = p.cercle
    return [[cx - r, cy - r], [cx + r, cy + r]]
  }
  if (p.arc) {
    const [cx, cy, r, debut, fin] = p.arc
    const sur = (deg) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))]
    return [sur(debut), sur(fin), ...AXES.filter((a) => dansArc(a, debut, fin)).map(sur)]
  }
  if (p.texte != null) {
    const [x, y] = p.pos
    const dx = largeurTexte(p.texte, p.hauteur) / 2
    const dy = p.hauteur / 2
    const a = rad(p.rotation ?? 0)
    const c = Math.cos(a)
    const s = Math.sin(a)
    return [[-dx, -dy], [dx, -dy], [dx, dy], [-dx, dy]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c])
  }
  return []
}

export function boitePrimitives(primitives) {
  const pts = primitives.flatMap(pointsPrimitive)
  if (!pts.length) return null
  const xs = pts.map((q) => q[0])
  const ys = pts.map((q) => q[1])
  const b = { xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys) }
  return { ...b, largeur: b.xmax - b.xmin, hauteur: b.ymax - b.ymin }
}

export const boiteSymbole = (code) => (SYMBOLES[code] ? boitePrimitives(SYMBOLES[code].primitives) : null)

// ─── Taille imprimée des symboles à taille fixe ────────────────────────────
//
// Mesurée par l'agence sur sa planche d'exemple au 1/100 (2026-11-20) : le
// plus grand côté de la boîte non tournée, en mm du papier (« ×n » d'une
// prise non compris). Seul tableau des tailles : planches A3 et Word (par
// `misePlanche`, la même taille à toutes les échelles) et écran (taille
// réelle d'après le 1/100 : 3,2 mm → 0,32 m dans le plan). Un symbole à
// taille réelle (appareils, réglette, goulotte, baie) n'y figure pas : sa
// boîte du catalogue fait foi. Le DXF insère les blocs du catalogue à
// l'échelle 1 et ne lit pas ce tableau.
export const TAILLE_SYMBOLE_DEFAUT_MM = 3.8
export const TAILLES_SYMBOLE_MM = {
  interrupteur: 3.2,
  rj45: 3.2,
  prise: 3.1,
  'detecteur-fumee': 3.8,
  applique: 4.1,
  dalle: 4.5,
}

/** Taille imprimée (mm, plus grand côté) d'un symbole à taille fixe ; null : taille réelle ou pas de symbole. */
export function tailleSymboleMm(code) {
  const s = SYMBOLES[code]
  if (!s || s.taille === 'reelle') return null
  return TAILLES_SYMBOLE_MM[code] ?? TAILLE_SYMBOLE_DEFAUT_MM
}

/**
 * Plus grande dimension (m) d'un symbole dans le plan, comme dessiné au
 * 1/100 : taille réelle du catalogue, ou celle du tableau (mm / 10). Null
 * sans symbole.
 */
export function tailleSymboleMetres(code) {
  const b = boiteSymbole(code)
  if (!b) return null
  const mm = tailleSymboleMm(code)
  return mm == null ? Math.max(b.largeur, b.hauteur) : mm / 10
}

const deuxDecimales = (v) => v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// « 0,60 × 0,45 m · taille réelle » : ce que la planche montre à l'agence
export function libelleTailleSymbole(code) {
  const b = boiteSymbole(code)
  if (!b) return ''
  const sorte = SYMBOLES[code].taille === 'reelle' ? 'taille réelle' : 'taille fixe'
  return `${deuxDecimales(b.largeur)} × ${deuxDecimales(b.hauteur)} m · ${sorte}`
}

// ─── Orientation et placement ───────────────────────────────────────────────

// Angle du plus long côté de la pièce, ramené dans ]-45°, 45°] : un symbole
// suit un plan tourné sans jamais se coucher de plus d'un huitième de tour
export function orientationPiece(contour) {
  if (!Array.isArray(contour) || contour.length < 2) return 0
  let plusLong = 0
  let angle = 0
  contour.forEach((a, i) => {
    const b = contour[(i + 1) % contour.length]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l = Math.hypot(dx, dy)
    if (l > plusLong + 1e-9) {
      plusLong = l
      angle = (Math.atan2(dy, dx) * 180) / Math.PI
    }
  })
  let r = ((angle % 90) + 90) % 90
  if (r > 45) r -= 90
  return Math.round(r * 1e6) / 1e6 || 0
}

// ─── Contre le mur ──────────────────────────────────────────────────────────

// Types posés contre un mur : leur dos (−y local) se tourne vers le mur le
// plus proche. Les autres (plafonniers, désordres, menuiseries…) suivent la
// pièce.
export const TYPES_MURAUX = new Set([
  'interrupteur', 'prise', 'rj45', 'applique', 'goulotte', 'tableau-electrique', 'baie-brassage',
  'radiateur', 'thermostat', 'lavabo', 'evier', 'wc', 'ballon-eau-chaude', 'chaudiere', 'grille',
  'entree-air', 'compteur-eau', 'compteur-gaz', 'compteur-electricite', 'extincteur', 'eclairage-secours',
])

// Au-delà, le point n'est plus « contre » un mur : le symbole suit la pièce
export const DISTANCE_MUR = 0.8

const contourValide = (c) => Array.isArray(c) && c.length >= 3 && c.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))

// Aire signée (positive : sommets dans le sens trigonométrique)
function aireSignee(contour) {
  let a = 0
  contour.forEach((p, i) => {
    const q = contour[(i + 1) % contour.length]
    a += p[0] * q[1] - q[0] * p[1]
  })
  return a / 2
}

function distanceSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

const angleSigne = (deg) => {
  let r = ((deg % 360) + 360) % 360
  if (r > 180) r -= 360
  return Math.round(r * 1e6) / 1e6 || 0
}

/**
 * Angle (degrés, sens trigonométrique du plan) d'un élément posé :
 *   - type mural à moins de `DISTANCE_MUR` d'un côté de sa pièce : l'angle de
 *     ce côté, retourné s'il le faut pour que +y local regarde l'intérieur
 *     (le dos du symbole contre le mur) — dans ]-180°, 180°] ;
 *   - sinon l'orientation de la pièce (`orientationPiece`) ;
 *   - sans pièce, 0.
 * La seule règle : DXF, plan du rapport et planches la lisent.
 */
export function orientationElement({ type, x, y } = {}, piece = null) {
  const contour = piece?.contour
  if (!contour) return 0
  if (!TYPES_MURAUX.has(type) || !contourValide(contour) || !Number.isFinite(x) || !Number.isFinite(y)) {
    return orientationPiece(contour)
  }
  let plusProche = Infinity
  let cote = null
  contour.forEach((a, i) => {
    const b = contour[(i + 1) % contour.length]
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-9) return
    const d = distanceSegment([x, y], a, b)
    if (d < plusProche - 1e-9) {
      plusProche = d
      cote = [a, b]
    }
  })
  if (!cote || plusProche >= DISTANCE_MUR) return orientationPiece(contour)
  const [a, b] = cote
  const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
  // Côté parcouru dans le sens trigonométrique : l'intérieur est à sa gauche,
  // c'est-à-dire du côté +y du côté tourné de son propre angle
  return angleSigne(aireSignee(contour) >= 0 ? angle : angle + 180)
}

// ─── Quantité (prises multiples) ────────────────────────────────────────────

const TYPES_QUANTITE = new Set(['prise', 'rj45'])
const EN_LETTRES = { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 }
const MULTIPLES = { double: 2, doubles: 2, triple: 3, triples: 3, quadruple: 4, quadruples: 4 }
// Ce que compte un nombre écrit devant : « 3 prises », « deux RJ45 »
const OBJETS = String.raw`(?:prises?|pc|rj\s*-?\s*45|rj|ports?|sorties?|socles?)\b`

const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Nombre de prises (ou de RJ45) qu'un élément représente, lu dans son
 * libellé : « ×3 », « x 3 », « 3 prises », « trois prises », « double »
 * (2), « triple » (3), « quadruple » (4). 1 sinon, et pour tout autre type.
 */
export function quantiteElement(e) {
  if (!TYPES_QUANTITE.has(e?.type)) return 1
  const t = sansAccents(e.libelle).replace(/×/g, 'x')
  const valide = (n) => (Number.isInteger(n) && n >= 1 ? n : null)
  const fois = t.match(/(?:^|[^a-z0-9])x\s*(\d+)/)
  if (fois) return valide(Number(fois[1])) ?? 1
  const chiffres = t.match(new RegExp(`(?:^|[^a-z0-9])(\\d+)\\s*${OBJETS}`))
  if (chiffres) return valide(Number(chiffres[1])) ?? 1
  const lettres = t.match(new RegExp(`\\b(${Object.keys(EN_LETTRES).join('|')})\\s+${OBJETS}`))
  if (lettres) return EN_LETTRES[lettres[1]]
  const multiple = t.match(new RegExp(`\\b(${Object.keys(MULTIPLES).join('|')})\\b`))
  if (multiple) return MULTIPLES[multiple[1]]
  return 1
}

// Angle ramené dans [0, 360[ : un arc tourné de -30° garde des bornes que
// tout lecteur DXF ou canevas comprend, et deux placements égaux s'écrivent
// pareil (le -0 et le 360 d'un arrondi deviennent 0)
const angleNormalise = (deg) => {
  const r = Math.round((((deg % 360) + 360) % 360) * 1e9) / 1e9
  return r >= 360 ? 0 : r || 0
}

/**
 * Primitives d'un symbole tournées de `angle` degrés (sens trigonométrique)
 * puis posées en (x, y), toujours en mètres. Mêmes sortes que le catalogue,
 * avec ce que la pose ajoute :
 *   - arc : bornes tournées, ramenées dans [0, 360[ ;
 *   - texte : `rotation` (degrés, sens trigonométrique, autour de `pos`) =
 *     celle du catalogue + `angle`, ramenée dans ]-90°, 90°] pour rester
 *     lisible (un symbole contre le mur du haut est tourné de 180° : son
 *     « RJ » ne se lit pas la tête en bas ; le texte étant centré sur `pos`,
 *     sa place ne change pas) — le DXF l'écrit en code 50, le canevas du
 *     rapport la retourne (y vers le bas).
 */
export function primitivesPlacees(code, { x = 0, y = 0, angle = 0 } = {}) {
  const symbole = SYMBOLES[code]
  if (!symbole) return []
  const a = rad(angle)
  const c = Math.cos(a)
  const s = Math.sin(a)
  const t = ([u, v]) => [x + u * c - v * s, y + u * s + v * c]
  return symbole.primitives.map((p) => {
    if (p.ligne) return { ligne: p.ligne.map(t) }
    if (p.polyligne) return { polyligne: p.polyligne.map(t), ferme: p.ferme }
    if (p.cercle) {
      const [cx, cy, r] = p.cercle
      return p.plein ? { cercle: [...t([cx, cy]), r], plein: true } : { cercle: [...t([cx, cy]), r] }
    }
    if (p.arc) {
      const [cx, cy, r, debut, fin] = p.arc
      return { arc: [...t([cx, cy]), r, angleNormalise(debut + angle), angleNormalise(fin + angle)] }
    }
    return { texte: p.texte, pos: t(p.pos), hauteur: p.hauteur, rotation: rotationLisible((p.rotation ?? 0) + angle) }
  })
}

// Dans ]-90°, 90°] : au-delà, le texte se lirait la tête en bas
function rotationLisible(deg) {
  let r = ((deg % 360) + 360) % 360
  if (r > 180) r -= 360
  if (r > 90) r -= 180
  else if (r <= -90) r += 180
  return Math.round(r * 1e9) / 1e9 || 0
}

// ─── Plusieurs symboles sur un même point ───────────────────────────────────
//
// « Un élément par chose dite » : une fenêtre et son volet sur P3. Le DXF et
// le plan du rapport les posent côte à côte le long de la pièce, par la même
// règle, pour que les deux se lisent pareil.

// Entre deux symboles posés sur le même point (mètres)
export const ECART_SYMBOLES = 0.05
// Rond d'un élément sans type (désordre non classé…) : de quoi le situer
export const RAYON_SANS_SYMBOLE = 0.05

/**
 * Décalage de chaque symbole d'un même point, le long de l'axe de la pièce :
 * le premier sur le point, chacun des suivants à droite du précédent
 * (`ECART_SYMBOLES` entre leurs boîtes).
 *
 * @param types codes de type dans l'ordre (null : élément sans symbole, un
 *   rond de `RAYON_SANS_SYMBOLE`) ; un même type n'est compté qu'une fois
 * @param echelle (type) → agrandissement du symbole (le rapport grossit les
 *   symboles à taille fixe ; le DXF les garde à 1)
 * @param angle (type) → rotation du symbole (degrés) par rapport au repère de
 *   la pièce : un symbole mural tourné contre son mur (`orientationElement`)
 *   occupe la boîte de ses primitives tournées
 * @returns { emplacements: [{ type, dx, boite }], boite } — `dx` en mètres
 *   dans le repère de la pièce, `boite` autour du point dans ce repère
 */
export function decalagesSymboles(types, { echelle = () => 1, angle = () => 0 } = {}) {
  const emplacements = []
  const boite = { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity }
  let bord = null
  for (const brut of types ?? []) {
    const type = brut && SYMBOLES[brut] ? brut : null
    if (emplacements.some((em) => em.type === type)) continue
    const k = echelle(type) || 1
    const rotation = type ? angle(type) || 0 : 0
    const b0 = type
      ? (rotation ? boitePrimitives(primitivesPlacees(type, { angle: rotation })) : boiteSymbole(type))
      : { xmin: -RAYON_SANS_SYMBOLE, ymin: -RAYON_SANS_SYMBOLE, xmax: RAYON_SANS_SYMBOLE, ymax: RAYON_SANS_SYMBOLE }
    const b = { xmin: b0.xmin * k, ymin: b0.ymin * k, xmax: b0.xmax * k, ymax: b0.ymax * k }
    const dx = bord === null ? 0 : bord + ECART_SYMBOLES - b.xmin
    bord = dx + b.xmax
    boite.xmin = Math.min(boite.xmin, dx + b.xmin)
    boite.xmax = Math.max(boite.xmax, dx + b.xmax)
    boite.ymin = Math.min(boite.ymin, b.ymin)
    boite.ymax = Math.max(boite.ymax, b.ymax)
    emplacements.push({ type, dx, boite: b })
  }
  return { emplacements, boite }
}

/**
 * Symboles des éléments relevés sur un même point, la seule règle du DXF, du
 * plan du rapport et des planches : un par type, chacun à son angle
 * (`orientationElement`, contre son mur s'il est mural), côte à côte le long
 * de la pièce du premier élément (`decalagesSymboles`).
 *
 * @param groupe éléments { type, x, y, pieceId } du même point
 * @param parId Map id → pièce
 * @param echelle comme pour `decalagesSymboles`
 * @returns { anglePiece, boite, emplacements: [{ type, dx, boite, angle }] }
 */
export function emplacementsDuPoint(groupe, parId = new Map(), { echelle } = {}) {
  const pieceDe = (e) => (e?.pieceId != null ? parId.get(e.pieceId) ?? null : null)
  const piece = pieceDe(groupe?.[0])
  const anglePiece = piece && Array.isArray(piece.contour) ? orientationPiece(piece.contour) : 0
  const angleSymbole = new Map()
  for (const e of groupe ?? []) {
    const type = e.type && SYMBOLES[e.type] ? e.type : null
    if (type && !angleSymbole.has(type)) angleSymbole.set(type, orientationElement({ type, x: Number(e.x), y: Number(e.y) }, pieceDe(e)))
  }
  const { emplacements, boite } = decalagesSymboles((groupe ?? []).map((e) => e.type), {
    echelle, angle: (type) => (angleSymbole.get(type) ?? anglePiece) - anglePiece,
  })
  return {
    anglePiece,
    boite,
    emplacements: emplacements.map((em) => ({ ...em, angle: em.type ? angleSymbole.get(em.type) ?? anglePiece : anglePiece })),
  }
}

// ─── SVG ────────────────────────────────────────────────────────────────────

const nb = (v) => String(arrondi(v))

// Données SVG d'un symbole : y retourné (le plan monte, l'écran descend).
// `SymboleEdl.jsx` n'a plus qu'à les dessiner.
export function symboleSvg(code) {
  const symbole = SYMBOLES[code]
  if (!symbole) return null
  const b = boitePrimitives(symbole.primitives)
  const marge = Math.max(0.02, 0.06 * Math.max(b.largeur, b.hauteur))
  const viewBox = [b.xmin - marge, -b.ymax - marge, b.largeur + 2 * marge, b.hauteur + 2 * marge].map(nb).join(' ')
  const pt = ([px, py]) => `${nb(px)},${nb(-py)}`
  const elements = symbole.primitives.map((p) => {
    if (p.ligne) {
      const [[x1, y1], [x2, y2]] = p.ligne
      return { type: 'line', x1: arrondi(x1), y1: arrondi(-y1), x2: arrondi(x2), y2: arrondi(-y2) }
    }
    if (p.polyligne) return { type: p.ferme ? 'polygon' : 'polyline', points: p.polyligne.map(pt).join(' ') }
    if (p.cercle) {
      const [cx, cy, r] = p.cercle
      return { type: 'circle', cx: arrondi(cx), cy: arrondi(-cy), r, ...(p.plein ? { plein: true } : {}) }
    }
    if (p.arc) {
      const [cx, cy, r, debut, fin] = p.arc
      const etendue = ((((fin - debut) % 360) + 360) % 360) || 360
      const sur = (deg) => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))]
      // Le sens trigonométrique du plan, une fois y retourné, est le sens
      // négatif du SVG : drapeau de balayage à 0
      return { type: 'path', d: `M ${pt(sur(debut))} A ${nb(r)} ${nb(r)} 0 ${etendue > 180 ? 1 : 0} 0 ${pt(sur(fin))}` }
    }
    return { type: 'text', x: arrondi(p.pos[0]), y: arrondi(-p.pos[1]), hauteur: p.hauteur, texte: p.texte, rotation: -(p.rotation ?? 0) || 0 }
  })
  return { viewBox, elements }
}

// Codes de type sans symbole (doit rester vide : vérifié par les tests)
export const typesSansSymbole = () => CALQUES.flatMap((c) => c.types.map((t) => t.code)).filter((code) => !SYMBOLES[code])
