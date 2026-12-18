// ─── Sous-tâches du planning de chantier ─────────────────────────────────────
//
// Une sous-tâche est une ligne du planning rattachée à sa tâche mère
// (`parent_id`, migration 093). La mère en est l'enveloppe : elle commence
// avec sa première sous-tâche, finit avec sa dernière, et son avancement est
// la moyenne de leurs avancements pondérée par leur durée. Conception :
// docs/superpowers/specs/2026-12-18-sous-taches-planning-design.md.
//
// Sans dépendance vers propagation.js : celle-ci s'appuie sur ce fichier.

import {
  parseDate, formatDateISO, isWorkingDay, estBloque, addWorkingDaysBlocked, dernierJourTache, dureeEntre,
} from './types'

const iso = (d) => (typeof d === 'string' ? d.split('T')[0] : formatDateISO(d))
const ouvre = (d, periodes) => isWorkingDay(d) && !estBloque(d, periodes)

function premierOuvre(date, periodes = []) {
  const d = parseDate(iso(date))
  let garde = 0
  while (!ouvre(d, periodes) && garde++ < 400) d.setDate(d.getDate() + 1)
  return d
}

export const estSousTache = (t) => t?.parent_id != null

/** Les tâches du planning général : sans les sous-tâches. */
export function tachesGenerales(tasks = []) {
  return tasks.some(estSousTache) ? tasks.filter((t) => !estSousTache(t)) : tasks
}

// Ordre d'une mère : chronologique, puis l'ordre saisi
function comparerSousTaches(a, b) {
  const da = iso(a.debut ?? '')
  const db = iso(b.debut ?? '')
  if (da !== db) return da < db ? -1 : 1
  if ((a.ordre ?? 0) !== (b.ordre ?? 0)) return (a.ordre ?? 0) - (b.ordre ?? 0)
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Map<idMère, [sous-tâches]>, chacune dans l'ordre chronologique. */
export function enfantsParMere(tasks = []) {
  const map = new Map()
  tasks.forEach((t) => {
    if (!estSousTache(t)) return
    if (!map.has(t.parent_id)) map.set(t.parent_id, [])
    map.get(t.parent_id).push(t)
  })
  map.forEach((liste) => liste.sort(comparerSousTaches))
  return map
}

/**
 * Début et durée (jours ouvrés) de la mère d'après ses sous-tâches : du
 * premier début au dernier jour de la plus tardive.
 *
 * @returns { debut: 'YYYY-MM-DD', duree } | null sans sous-tâche datée
 */
export function enveloppe(enfants = [], periodes = []) {
  let debut = null
  let fin = null
  enfants.forEach((e) => {
    if (!e.debut) return
    const d = parseDate(iso(e.debut))
    const f = dernierJourTache(d, e.duree, periodes)
    if (!debut || d < debut) debut = d
    if (!fin || f > fin) fin = f
  })
  if (!debut) return null
  return { debut: formatDateISO(debut), duree: dureeEntre(debut, fin, periodes) }
}

/**
 * Avancement de la mère : moyenne des sous-tâches pondérée par leur durée.
 * Même règle que `planning_recalculer_mere` (migration 093).
 */
export function avancementMere(enfants = []) {
  let total = 0
  let fait = 0
  enfants.forEach((e) => {
    const duree = Math.max(1, Number(e.duree) || 1)
    total += duree
    fait += duree * Math.min(100, Math.max(0, Number(e.avancement) || 0))
  })
  return total > 0 ? Math.round(fait / total) : 0
}

/**
 * Tâches dont la mère porte l'avancement calculé de ses sous-tâches : un
 * pointage fait à l'écran se voit sur la mère avant le retour de la base.
 */
export function avecMeresCalculees(tasks = []) {
  const enfants = enfantsParMere(tasks)
  if (enfants.size === 0) return tasks
  return tasks.map((t) => (enfants.has(t.id) ? { ...t, avancement: avancementMere(enfants.get(t.id)) } : t))
}

/**
 * Mères dont les dates enregistrées ne sont plus celles de leur enveloppe
 * (après un décalage du planning, une fermeture modifiée, une sous-tâche
 * supprimée).
 *
 * @returns [{ id, debut, duree }]
 */
export function enveloppesAJour(tasks = [], periodes = []) {
  const resultat = []
  enfantsParMere(tasks).forEach((liste, mereId) => {
    const mere = tasks.find((t) => t.id === mereId)
    const env = enveloppe(liste, periodes)
    if (!mere || !env) return
    if (iso(mere.debut ?? '') !== env.debut || Number(mere.duree) !== env.duree) {
      resultat.push({ id: mereId, debut: env.debut, duree: env.duree })
    }
  })
  return resultat
}

// ─── Écart en jours ouvrés ───────────────────────────────────────────────────

/**
 * Écart signé en jours ouvrés (week-ends et fermetures bloquantes exclus)
 * entre les premiers jours ouvrés à partir de `ancien` et de `nouveau` : ce
 * dont une mère déplacée décale ses sous-tâches.
 */
export function ecartOuvre(ancien, nouveau, periodes = []) {
  const a = premierOuvre(ancien, periodes)
  const b = premierOuvre(nouveau, periodes)
  const sens = b > a ? 1 : -1
  let n = 0
  const d = new Date(a)
  let garde = 0
  while (formatDateISO(d) !== formatDateISO(b) && garde++ < 20000) {
    d.setDate(d.getDate() + sens)
    if (ouvre(d, periodes)) n += sens
  }
  return n
}

/** Date décalée de `ecart` jours ouvrés, posée sur un jour ouvré. */
export function decalerDate(date, ecart, periodes = []) {
  const depart = premierOuvre(date, periodes)
  return formatDateISO(premierOuvre(addWorkingDaysBlocked(depart, ecart, periodes), periodes))
}

// ─── Nouvelle sous-tâche ─────────────────────────────────────────────────────

/**
 * Place d'une nouvelle sous-tâche : la première reprend toute la tâche (on la
 * découpe ensuite), les suivantes commencent le jour ouvré qui suit la fin de
 * la dernière, pour une semaine.
 *
 * @returns { debut, duree, nom }
 */
export function sousTacheParDefaut(mere, enfants = [], periodes = []) {
  if (enfants.length === 0) {
    return { debut: iso(mere.debut), duree: Math.max(1, Number(mere.duree) || 1), nom: mere.nom ?? '' }
  }
  let fin = null
  enfants.forEach((e) => {
    if (!e.debut) return
    const f = dernierJourTache(e.debut, e.duree, periodes)
    if (!fin || f > fin) fin = f
  })
  const debut = fin ? addWorkingDaysBlocked(fin, 1, periodes) : premierOuvre(mere.debut, periodes)
  return { debut: formatDateISO(debut), duree: 5, nom: '' }
}

// ─── Vue Détail ──────────────────────────────────────────────────────────────

/** Cible d'une adresse `?detail=zone:<id>` ou `lot:<id>` (`lot:sans` : sans lot). */
export function lireDetail(valeur) {
  const m = /^(zone|lot):(.+)$/.exec(valeur ?? '')
  if (!m) return null
  return { type: m[1], id: m[1] === 'lot' && m[2] === 'sans' ? null : m[2] }
}

export function ecrireDetail(detail) {
  if (!detail) return null
  return `${detail.type}:${detail.type === 'lot' && detail.id == null ? 'sans' : detail.id}`
}

const memeId = (a, b) => String(a ?? '') === String(b ?? '')

/**
 * Lignes de la vue Détail, au format des lignes « par zone » de la timeline
 * et de la colonne (`buildRowsByZone`) : un en-tête, puis chaque tâche de la
 * zone ou du lot suivie de ses sous-tâches (`niveau` 1). En zone, une tâche
 * d'ailleurs qui a un segment ici a sa ligne de segments, comme dans la vue
 * par zone.
 *
 * @param tasks toutes les tâches, dans l'ordre d'affichage (sous-tâches comprises)
 * @param detail { type: 'zone' | 'lot', id }
 */
export function lignesDetail({ tasks = [], segments = [], zones = [], lots = [], detail }) {
  if (!detail) return []
  const generales = tachesGenerales(tasks)
  const enfants = enfantsParMere(tasks)
  const zone = detail.type === 'zone' ? zones.find((z) => memeId(z.id, detail.id)) : null
  const lot = detail.type === 'lot' ? lots.find((l) => memeId(l.id, detail.id)) : null

  const rows = [{
    type: 'header-zone',
    id: 'header-detail',
    zoneId: zone?.id ?? null,
    displayName: zone?.nom ?? (lot ? `${lot.num_lot ? `${lot.num_lot} – ` : ''}${lot.nom}` : 'Sans lot'),
    couleur: zone?.couleur ?? lot?.couleur ?? '#C9C4C0',
  }]

  let numero = 0
  generales.forEach((t) => {
    const dans = detail.type === 'zone' ? memeId(t.zone_id, detail.id) : memeId(t.lot_id, detail.id)
    const segsTache = segments.filter((s) => s.tache_id === t.id)
    const segsIci = detail.type === 'zone' ? segsTache.filter((s) => memeId(s.zone_id, detail.id)) : []
    if (!dans && segsIci.length === 0) return
    numero++
    const num = String(numero).padStart(2, '0')

    if (!dans) {
      rows.push({
        type: 'task-row', id: `detail-seg-${t.id}`, task: t, zoneId: zone?.id ?? null, lotId: t.lot_id,
        showMainBar: false, visibleSegmentIds: segsIci.map((s) => s.id),
        displayName: segsIci[0]?.nom ?? t.nom, numero: num, niveau: 0,
      })
      return
    }

    const sous = enfants.get(t.id) ?? []
    rows.push({
      type: 'task-row', id: `detail-${t.id}`, task: t, zoneId: zone?.id ?? null, lotId: t.lot_id,
      showMainBar: true,
      visibleSegmentIds: (detail.type === 'zone'
        ? segsTache.filter((s) => !s.zone_id || memeId(s.zone_id, detail.id))
        : segsTache).map((s) => s.id),
      displayName: t.nom, numero: num, niveau: 0, detaillee: sous.length > 0,
    })
    sous.forEach((s, k) => {
      rows.push({
        type: 'task-row', id: `detail-${s.id}`, task: s, zoneId: zone?.id ?? null, lotId: s.lot_id,
        showMainBar: true, visibleSegmentIds: [],
        displayName: s.nom, numero: `${num}.${k + 1}`, niveau: 1,
      })
    })
  })
  return rows
}

// ─── Pointage en visite ──────────────────────────────────────────────────────

/**
 * Lignes à pointer dans un lot, en visite : chaque tâche, et sous une tâche
 * détaillée ses sous-tâches — c'est elles qu'on pointe, la tâche porte
 * l'avancement calculé.
 *
 * @param taches les tâches du lot, dans leur ordre, sous-tâches comprises
 *   (elles peuvent être absentes de la liste du lot : elles sont prises dans
 *   `toutes`)
 * @returns [{ tache, niveau: 0 | 1, calculee }]
 */
export function lignesAPointer(taches = [], toutes = taches) {
  const enfants = enfantsParMere(toutes)
  const lignes = []
  tachesGenerales(taches).forEach((t) => {
    const sous = enfants.get(t.id) ?? []
    if (sous.length === 0) {
      lignes.push({ tache: t, niveau: 0, calculee: false })
      return
    }
    lignes.push({ tache: { ...t, avancement: avancementMere(sous) }, niveau: 0, calculee: true })
    sous.forEach((s) => lignes.push({ tache: s, niveau: 1, calculee: false }))
  })
  return lignes
}

// ─── Roue d'une barre ────────────────────────────────────────────────────────

/**
 * Pétales de la roue d'une tâche de chantier. Une mère ne s'allonge pas à la
 * main (sa durée est celle de ses sous-tâches) et ne se duplique pas (la copie
 * n'emporterait pas ses sous-tâches) ; une sous-tâche ne se découpe pas, ni ne
 * reçoit de segment.
 */
export function actionsTacheChantier({ mere = false, sousTache = false, disponible = true } = {}) {
  if (sousTache) return ['params', 'move', 'resize', 'dep', 'del']
  if (mere) return ['params', 'move', 'soustache', 'dep', 'del']
  return disponible
    ? ['params', 'move', 'resize', 'segment', 'soustache', 'dep', 'dup', 'del']
    : ['params', 'move', 'resize', 'segment', 'dep', 'dup', 'del']
}

/** Une tâche et une de ses sous-tâches ne se lient pas entre elles. */
export function lienInterdit(tasks = [], deId, versId) {
  const de = tasks.find((t) => t.id === deId)
  const vers = tasks.find((t) => t.id === versId)
  if (!de || !vers) return false
  return de.parent_id === vers.id || vers.parent_id === de.id
}
