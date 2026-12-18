// Ligne d'avancement (ligne de pointage) du planning de chantier : un trait
// vertical à la date du jour qui, sur chaque tâche concernée, vient pointer
// l'endroit de la barre atteint par son avancement réel — vers la gauche en
// retard, vers la droite en avance. Commune à l'écran et au PDF.

import { addWorkingDaysBlocked, dernierJourTache, parseDate } from './types'
import { lendemain } from './geometrie'

export const COULEUR_LIGNE_AVANCEMENT = '#D62828'
export const EPAISSEUR_LIGNE_AVANCEMENT = 3
export const TIRETS_LIGNE_AVANCEMENT = '9 5'

function minuit(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

/**
 * Endroit de la barre atteint par l'avancement de la tâche, en jours ouvrés
 * (week-ends et fermetures bloquantes non comptés, comme la barre) : une
 * tâche de 10 jours à 40 % est pointée au début de son 5ᵉ jour ouvré. Une
 * tâche exactement à jour est donc pointée sur `jour` même.
 *
 * `null` quand la tâche ne fait pas de pointe et que la ligne passe tout
 * droit : pas commencée et prévue plus tard, ou finie et prévue finie.
 *
 * @returns { date, fraction } | null — début de `date`, plus `fraction` de
 *   ce jour (l'avancement tombe rarement sur un jour entier)
 */
export function pointageTache(tache, jour, periodes = []) {
  if (!tache?.debut) return null
  const duree = Math.max(1, Number(tache.duree) || 1)
  const avancement = Math.min(100, Math.max(0, Number(tache.avancement) || 0))
  const debut = parseDate(String(tache.debut).split('T')[0])
  const dernier = dernierJourTache(debut, duree, periodes)
  const aujourdhui = minuit(jour)

  if (avancement === 0 && debut >= aujourdhui) return null
  if (avancement === 100 && dernier < aujourdhui) return null
  return pointAvancement(tache, periodes)
}

/**
 * Endroit de la barre atteint par l'avancement, quelle que soit la date du
 * jour : c'est aussi le bout de la partie foncée de la barre, pour que la
 * pointe de la ligne tombe dessus.
 *
 * @returns { date, fraction } | null
 */
export function pointAvancement(tache, periodes = []) {
  if (!tache?.debut) return null
  const duree = Math.max(1, Number(tache.duree) || 1)
  const avancement = Math.min(100, Math.max(0, Number(tache.avancement) || 0))
  const debut = parseDate(String(tache.debut).split('T')[0])
  const faits = (avancement / 100) * duree
  if (faits >= duree) return { date: lendemain(dernierJourTache(debut, duree, periodes)), fraction: 0 }
  const entiers = Math.floor(faits)
  return {
    date: entiers === 0 ? debut : addWorkingDaysBlocked(debut, entiers, periodes),
    fraction: faits - entiers,
  }
}

/**
 * Sommets de la ligne, du haut au bas du planning. Elle descend sur `xJour`
 * et, sur chaque ligne qui a une pointe, part du haut de la ligne vers le
 * point pointé (au milieu de la ligne) puis revient au bas de la ligne : une
 * seule ligne d'un seul tenant, droite là où rien n'est pointé.
 *
 * Écrite sans import ni syntaxe récente : le PDF la recopie dans sa page
 * (`toString`) pour tracer la ligne une fois le tableau mesuré.
 *
 * @param pointes [{ x, haut, bas }] — une par ligne pointée, en pixels
 * @returns [[x, y], …]
 */
export function sommetsLigneAvancement(xJour, haut, bas, pointes) {
  var tri = pointes.slice().sort(function (a, b) { return a.haut - b.haut })
  var sommets = [[xJour, haut]]
  for (var i = 0; i < tri.length; i++) {
    var p = tri[i]
    if (Math.abs(p.x - xJour) < 0.5) continue
    sommets.push([xJour, p.haut], [p.x, (p.haut + p.bas) / 2], [xJour, p.bas])
  }
  sommets.push([xJour, bas])
  return sommets
}
