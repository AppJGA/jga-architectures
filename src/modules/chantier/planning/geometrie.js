// Bornes des barres du planning chantier, communes à la modale et aux trois vues.
//
// La durée d'une tâche est en jours ouvrés : ni les week-ends ni les fermetures
// bloquantes ne comptent. Toutes les vues doivent donc partir du dernier jour
// réel de la tâche. Les vues semaine et mois convertissaient auparavant la durée
// en semaines (÷ 7) ou en mois (÷ 30) comme s'il s'agissait de jours calendaires :
// une tâche de trois mois et demi s'arrêtait un mois trop tôt.

import { dernierJourTache, dureeEntre, parseDate, addWorkingDaysBlocked } from './types'
import { skipBlockedPeriods } from './propagation'

const JOUR_MS = 24 * 3600 * 1000

// Écart en jours calendaires entre deux dates à minuit. Arrondi, et non tronqué :
// entre une date d'hiver et une date d'été, l'écart fait N jours moins une heure,
// et Math.floor faisait tomber chaque lundi dans la semaine précédente.
export function joursEntre(debut, fin) {
  return Math.round((fin.getTime() - debut.getTime()) / JOUR_MS)
}

export function lendemain(date) {
  const d = new Date(date)
  d.setDate(d.getDate() + 1)
  return d
}

// ── Vue jour ─────────────────────────────────────────────────────────────────

// `dayPositions[i]` : bord gauche du i-ème jour depuis `dateRef` (week-ends réduits)
export function xAtDate(date, dateRef, dayPositions) {
  const offset = Math.round((date.getTime() - dateRef.getTime()) / (1000 * 3600 * 24))
  if (offset <= 0) return 0
  if (offset >= dayPositions.length - 1) return dayPositions[dayPositions.length - 1]
  return dayPositions[offset]
}

// ── Vue semaine ──────────────────────────────────────────────────────────────

// Index de semaine depuis la date de référence (toujours un lundi)
export function weekIndexFromRef(date, dateRef) {
  return Math.floor(joursEntre(dateRef, date) / 7)
}

// Barre alignée sur des semaines entières : de la semaine du début à celle du
// dernier jour incluse.
export function barreSemaine(debut, duree, dateRef, weekWidth, periodes = []) {
  const debutIdx = weekIndexFromRef(debut, dateRef)
  const finIdx = weekIndexFromRef(dernierJourTache(debut, duree, periodes), dateRef)
  return { left: debutIdx * weekWidth, width: (finIdx - debutIdx + 1) * weekWidth }
}

// ── Vue mois ─────────────────────────────────────────────────────────────────

// Position du début de la journée : le 1er d'un mois tombe sur le trait du mois,
// comme la colonne d'un jour en vue jour.
export function xAtDateMonth(date, months, monthWidth) {
  const refMois = months[0]
  if (!refMois) return 0
  const totalMonths = (date.getFullYear() - refMois.year) * 12 + (date.getMonth() - refMois.month)
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  return (totalMonths + (date.getDate() - 1) / daysInMonth) * monthWidth
}

// Barre proportionnelle aux jours du calendrier : elle s'arrête à la fin du
// dernier jour de la tâche.
export function barreMois(debut, duree, months, monthWidth, periodes = []) {
  const left = xAtDateMonth(debut, months, monthWidth)
  const fin = lendemain(dernierJourTache(debut, duree, periodes))
  return { left, width: xAtDateMonth(fin, months, monthWidth) - left }
}

// ── Conversion inverse ───────────────────────────────────────────────────────

// Inverse de xAtDate/weekIndexFromRef/xAtDateMonth : convertit une position en
// pixels (dans le référentiel du contenu de la timeline, pas de la fenêtre) en
// date, selon le mode de vue actif.
export function dateForX(x, geo) {
  if (geo.viewMode === 'month') {
    const idx = Math.floor(x / geo.monthWidth)
    const m0 = geo.months[0]
    if (!m0) return new Date(geo.dateRef)
    return new Date(m0.year, m0.month + idx, 1)
  }
  if (geo.viewMode === 'week') {
    const idx = Math.floor(x / geo.weekWidth)
    const d = new Date(geo.dateRef)
    d.setDate(d.getDate() + idx * 7)
    return d
  }
  // Vue jour : recherche dans dayPositions (paliers cumulés, colonnes week-end réduites)
  const { dayPositions, dateRef } = geo
  let idx = 0
  while (idx < dayPositions.length - 1 && dayPositions[idx + 1] <= x) idx++
  const d = new Date(dateRef)
  d.setDate(d.getDate() + idx)
  return d
}

// Jour dont la colonne contient `x` en vue mois, au jour près (dateForX, lui,
// renvoie le 1er du mois : c'est la maille du dessin d'une nouvelle tâche).
function jourSousXMois(x, months, monthWidth, arrondi = Math.floor) {
  const m0 = months[0]
  const idx = Math.floor(x / monthWidth)
  const joursDuMois = new Date(m0.year, m0.month + idx + 1, 0).getDate()
  const jour = arrondi((x / monthWidth - idx) * joursDuMois)
  return new Date(m0.year, m0.month + idx, 1 + jour)
}

// ── Étirement d'une barre ────────────────────────────────────────────────────

function decaler(date, jours) {
  const d = new Date(date)
  d.setDate(d.getDate() + jours)
  return d
}

// Lundi et vendredi de la semaine d'une date
function lundi(date) { return decaler(date, -((date.getDay() + 6) % 7)) }
function vendredi(date) { return decaler(lundi(date), 4) }

/**
 * Nouvelles bornes d'une barre (tâche ou segment) après un geste sur l'une de
 * ses poignées. Le geste fixe une DATE — la colonne sous la poignée, le
 * vendredi (fin) ou le lundi (début) de la semaine visée en vue semaine — et la
 * durée en jours ouvrés s'en déduit. L'autre bord ne bouge pas.
 *
 * @returns { debut: Date, duree }
 */
export function redimensionnerBarre({ cote, debut, duree, dx, geo, periodes = [], minDuree = 1 }) {
  const debutInitial = parseDate(debut)
  const dernierJour = dernierJourTache(debutInitial, duree, periodes)

  if (cote === 'right') {
    let fin
    if (geo.viewMode === 'week') {
      fin = decaler(vendredi(dernierJour), 7 * Math.round(dx / geo.weekWidth))
      if (fin < debutInitial) fin = vendredi(debutInitial)
    } else if (geo.viewMode === 'month') {
      const x = xAtDateMonth(lendemain(dernierJour), geo.months, geo.monthWidth) + dx
      fin = decaler(jourSousXMois(x, geo.months, geo.monthWidth), -1)
    } else {
      const x = xAtDate(lendemain(dernierJour), geo.dateRef, geo.dayPositions) + dx
      fin = dateForX(x - 1, geo)
    }
    if (fin < debutInitial) fin = debutInitial
    return { debut: debutInitial, duree: Math.max(minDuree, dureeEntre(debutInitial, fin, periodes)) }
  }

  let nouveauDebut
  if (geo.viewMode === 'week') {
    nouveauDebut = decaler(lundi(debutInitial), 7 * Math.round(dx / geo.weekWidth))
  } else if (geo.viewMode === 'month') {
    const x = xAtDateMonth(debutInitial, geo.months, geo.monthWidth) + dx
    nouveauDebut = jourSousXMois(x, geo.months, geo.monthWidth)
  } else {
    nouveauDebut = dateForX(xAtDate(debutInitial, geo.dateRef, geo.dayPositions) + dx, geo)
  }
  // Une tâche ne démarre ni un week-end ni pendant une fermeture
  nouveauDebut = skipBlockedPeriods(nouveauDebut, periodes)
  if (nouveauDebut > dernierJour) {
    // Poignée tirée au-delà de la fin : la barre garde sa dernière semaine
    // (vue semaine) ou son dernier jour
    const plancher = geo.viewMode === 'week' ? skipBlockedPeriods(lundi(dernierJour), periodes) : dernierJour
    nouveauDebut = plancher > dernierJour ? dernierJour : plancher
  }
  return {
    debut: nouveauDebut,
    duree: Math.max(minDuree, dureeEntre(nouveauDebut, dernierJour, periodes)),
  }
}

/**
 * Nouveau début d'une barre glissée de `dx` pixels, durée inchangée.
 *
 * Vue semaine : par semaines entières, calé sur le lundi, et seulement si le
 * geste atteint une demi-semaine — un tremblement ne déplace rien. Vues jour et
 * mois : le jour sous le bord gauche de la barre. L'ancienne conversion par une
 * largeur de jour moyenne, suivie d'un recalage au 1er du mois le plus proche,
 * pouvait envoyer la barre dans le sens opposé au geste.
 */
export function deplacerBarre({ debut, dx, geo, periodes = [] }) {
  const debutInitial = parseDate(debut)
  let nouveau
  if (geo.viewMode === 'week') {
    const semaines = Math.round(dx / geo.weekWidth)
    if (semaines === 0) return debutInitial
    nouveau = decaler(lundi(debutInitial), 7 * semaines)
  } else if (geo.viewMode === 'month') {
    const x = xAtDateMonth(debutInitial, geo.months, geo.monthWidth) + dx
    nouveau = jourSousXMois(x, geo.months, geo.monthWidth, Math.round)
  } else {
    nouveau = dateForX(xAtDate(debutInitial, geo.dateRef, geo.dayPositions) + dx, geo)
  }
  return skipBlockedPeriods(nouveau, periodes)
}

/**
 * Nouvelle date d'un jalon glissé de `dx` pixels. Contrairement à une barre,
 * il n'a pas de durée et peut tomber n'importe quel jour (une réunion, une
 * livraison un samedi) : le jour retenu est celui dont le bord gauche — là où
 * le jalon est dessiné — est le plus proche du doigt. Vue semaine : au jour
 * près, à l'échelle d'une semaine.
 */
export function deplacerJalon({ date, dx, geo }) {
  const initial = parseDate(date)
  if (geo.viewMode === 'week') return decaler(initial, Math.round(dx / (geo.weekWidth / 7)))
  if (geo.viewMode === 'month') {
    return jourSousXMois(xAtDateMonth(initial, geo.months, geo.monthWidth) + dx, geo.months, geo.monthWidth, Math.round)
  }
  const cible = xAtDate(initial, geo.dateRef, geo.dayPositions) + dx
  const sous = dateForX(cible, geo)
  const apres = lendemain(sous)
  const ecart = (d) => Math.abs(xAtDate(d, geo.dateRef, geo.dayPositions) - cible)
  return ecart(apres) < ecart(sous) ? apres : sous
}

// ── Périodes ─────────────────────────────────────────────────────────────────

/**
 * Position d'une période [début, fin incluse]. Vue semaine : semaines entières,
 * comme les barres. Vues jour et mois : au jour près, comme les barres — en vue
 * mois, une fermeture du 3 au 21 août ne doit pas hachurer tout le mois.
 */
export function periodeGeometry(dateDebut, dateFinInclusive, geo) {
  if (geo.viewMode === 'week') {
    const debutIdx = weekIndexFromRef(dateDebut, geo.dateRef)
    const finIdx = weekIndexFromRef(dateFinInclusive, geo.dateRef)
    return { left: debutIdx * geo.weekWidth, width: (finIdx - debutIdx + 1) * geo.weekWidth }
  }
  if (geo.viewMode === 'month') {
    const left = xAtDateMonth(dateDebut, geo.months, geo.monthWidth)
    return { left, width: Math.max(2, xAtDateMonth(lendemain(dateFinInclusive), geo.months, geo.monthWidth) - left) }
  }
  const left = xAtDate(dateDebut, geo.dateRef, geo.dayPositions)
  return { left, width: Math.max(4, xAtDate(lendemain(dateFinInclusive), geo.dateRef, geo.dayPositions) - left) }
}

// ── Étendue ──────────────────────────────────────────────────────────────────

/**
 * Premier et dernier jour occupés du planning : délais avant et après,
 * segments et jalons compris, fermetures déduites comme sur les barres.
 * Sert à borner la timeline et les exports ; `null` pour un planning vide.
 *
 * @returns { debut: Date, fin: Date } | null — fin incluse
 */
export function etenduePlanning({ tasks = [], segments = [], jalons = [], periodes = [] }) {
  let debut = null
  let fin = null
  const inclure = (d, f = d) => {
    if (!debut || d < debut) debut = new Date(d)
    if (!fin || f > fin) fin = new Date(f)
  }

  tasks.forEach((t) => {
    if (!t.debut) return
    const dernier = dernierJourTache(t.debut, t.duree, periodes)
    inclure(parseDate(t.debut), dernier)
    if (t.appro_actif && t.appro_duree > 0) inclure(addWorkingDaysBlocked(t.debut, -t.appro_duree, periodes))
    if (t.delai_apres > 0) {
      const debutDelai = addWorkingDaysBlocked(dernier, 1, periodes)
      inclure(debutDelai, dernierJourTache(debutDelai, t.delai_apres, periodes))
    }
  })
  segments.forEach((sg) => {
    if (sg.date_debut) inclure(parseDate(sg.date_debut), dernierJourTache(sg.date_debut, sg.duree_jours, periodes))
  })
  jalons.forEach((j) => { if (j.date) inclure(parseDate(String(j.date).split('T')[0])) })

  return debut ? { debut, fin } : null
}

// ── Portions en pause ────────────────────────────────────────────────────────

function periodeBloquanteDu(date, periodes) {
  return periodes.find((p) => p.est_bloquante !== false && p.date_debut && p.date_fin
    && date >= parseDate(p.date_debut) && date <= parseDate(p.date_fin)) ?? null
}

/**
 * Plages d'une barre (tâche ou segment) qui traversent une fermeture
 * bloquante : la barre les enjambe mais la tâche n'y avance pas. L'écran les
 * dessine en contour seul, sous les hachures de la période — une barre pleine
 * laissait croire que l'on travaillait pendant les congés.
 *
 * Vue semaine : comme le fond de la période, dessiné sur les semaines qu'elle
 * touche, toute semaine de la barre qui contient un jour de fermeture est en
 * pause (demande de l'agence, 2026-12-18 : les hachures de la barre allaient
 * seulement sur les semaines sans aucun jour travaillé, et une fermeture
 * commencée un mercredi laissait la barre pleine sur sa première semaine).
 * Vues jour et mois : au jour près.
 *
 * @returns [{ debut, fin, periode }] — dates incluses, `periode` : celle du
 *   premier jour bloqué de la plage (sa couleur)
 */
export function plagesEnPause(debut, duree, periodes = [], viewMode = 'day') {
  if (!periodes.some((p) => p.est_bloquante !== false)) return []
  const d0 = parseDate(debut)
  const fin = dernierJourTache(d0, duree, periodes)

  if (viewMode === 'week') {
    const plages = []
    for (let l = lundi(d0); l <= fin; l = decaler(l, 7)) {
      let periode = null
      for (let k = 0; k < 7 && !periode; k++) {
        const jour = decaler(l, k)
        if (jour < d0 || jour > fin) continue
        periode = periodeBloquanteDu(jour, periodes)
      }
      if (!periode) continue
      const precedente = plages[plages.length - 1]
      if (precedente && joursEntre(precedente.fin, l) === 1) precedente.fin = decaler(l, 6)
      else plages.push({ debut: l, fin: decaler(l, 6), periode })
    }
    return plages
  }

  const plages = []
  let courante = null
  for (let jour = d0; jour <= fin; jour = decaler(jour, 1)) {
    const p = periodeBloquanteDu(jour, periodes)
    if (p) {
      if (courante) courante.fin = jour
      else courante = { debut: jour, fin: jour, periode: p }
    } else if (courante) {
      plages.push(courante)
      courante = null
    }
  }
  if (courante) plages.push(courante)
  return plages
}

/**
 * Les mêmes plages en pixels, relatives au bord gauche de la barre et rognées
 * à sa largeur. Positions calculées comme les barres et les périodes.
 *
 * @returns [{ x, largeur, periode }]
 */
export function pausesDeLaBarre(debut, duree, geo, barre) {
  return plagesEnPause(debut, duree, geo.periodes ?? [], geo.viewMode).map((plage) => {
    let gauche
    let droite
    if (geo.viewMode === 'week') {
      gauche = weekIndexFromRef(plage.debut, geo.dateRef) * geo.weekWidth
      droite = (weekIndexFromRef(plage.fin, geo.dateRef) + 1) * geo.weekWidth
    } else if (geo.viewMode === 'month') {
      gauche = xAtDateMonth(plage.debut, geo.months, geo.monthWidth)
      droite = xAtDateMonth(lendemain(plage.fin), geo.months, geo.monthWidth)
    } else {
      gauche = xAtDate(plage.debut, geo.dateRef, geo.dayPositions)
      droite = xAtDate(lendemain(plage.fin), geo.dateRef, geo.dayPositions)
    }
    const x = Math.max(0, gauche - barre.left)
    const largeur = Math.min(barre.width, droite - barre.left) - x
    return { x, largeur, periode: plage.periode }
  }).filter((p) => p.largeur > 0.5)
}
