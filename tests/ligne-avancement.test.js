// Ligne d'avancement du planning de chantier : où pointe chaque tâche, et
// tracé d'un seul tenant de la ligne.

process.env.TZ = 'Europe/Paris'

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { pointageTache, sommetsLigneAvancement } from '../src/modules/chantier/planning/ligneAvancement.js'
import { formatDateISO, parseDate } from '../src/modules/chantier/planning/types.js'

// Tâche de 10 jours ouvrés : lundi 30 novembre → vendredi 11 décembre 2026
const TACHE = { debut: '2026-11-30', duree: 10, avancement: 0 }
const avec = (avancement) => ({ ...TACHE, avancement })
const jour = (iso) => parseDate(iso)
const pointe = (p) => p && [formatDateISO(p.date), Math.round(p.fraction * 100) / 100]

describe('pointageTache', () => {
  test('tâche exactement à jour : pointée sur la date du jour', () => {
    // Lundi 7 décembre : 5 jours faits sur 10
    assert.deepEqual(pointe(pointageTache(avec(50), jour('2026-12-07'))), ['2026-12-07', 0])
  })

  test('tâche en retard : pointée avant la date du jour', () => {
    // 40 % = 4 jours faits : début du 5ᵉ jour ouvré, le vendredi 4
    assert.deepEqual(pointe(pointageTache(avec(40), jour('2026-12-09'))), ['2026-12-04', 0])
  })

  test('tâche en avance : pointée après la date du jour', () => {
    assert.deepEqual(pointe(pointageTache(avec(80), jour('2026-12-02'))), ['2026-12-10', 0])
  })

  test('un avancement entre deux jours garde sa fraction', () => {
    // 25 % de 10 jours = 2,5 jours : milieu du 3ᵉ jour
    assert.deepEqual(pointe(pointageTache(avec(25), jour('2026-12-07'))), ['2026-12-02', 0.5])
  })

  test('commencée en retard à 0 % : pointée sur son début', () => {
    assert.deepEqual(pointe(pointageTache(avec(0), jour('2026-12-03'))), ['2026-11-30', 0])
  })

  test('pas commencée et prévue plus tard : pas de pointe', () => {
    assert.equal(pointageTache(avec(0), jour('2026-11-25')), null)
    assert.equal(pointageTache(avec(0), jour('2026-11-30')), null)
  })

  test('commencée avant son début prévu : pointée en avance', () => {
    assert.deepEqual(pointe(pointageTache(avec(20), jour('2026-11-25'))), ['2026-12-02', 0])
  })

  test('terminée et prévue terminée : pas de pointe', () => {
    assert.equal(pointageTache(avec(100), jour('2026-12-14')), null)
  })

  test('terminée avant sa fin prévue : pointée au bout de la barre', () => {
    // Le lendemain du dernier jour : là où la barre s'arrête
    assert.deepEqual(pointe(pointageTache(avec(100), jour('2026-12-08'))), ['2026-12-12', 0])
  })

  test('pas finie après sa fin prévue : pointée en retard', () => {
    assert.deepEqual(pointe(pointageTache(avec(90), jour('2026-12-16'))), ['2026-12-11', 0])
  })

  test('une fermeture bloquante ne compte pas comme du travail', () => {
    const fermeture = [{ date_debut: '2026-12-07', date_fin: '2026-12-11', est_bloquante: true }]
    // 60 % = 6 jours faits : 5 avant la fermeture, 1 après → début du mardi 15
    assert.deepEqual(pointe(pointageTache(avec(60), jour('2026-12-15'), fermeture)), ['2026-12-15', 0])
  })

  test('une période informative ne décale rien', () => {
    const info = [{ date_debut: '2026-12-07', date_fin: '2026-12-11', est_bloquante: false }]
    assert.deepEqual(pointe(pointageTache(avec(60), jour('2026-12-08'), info)), ['2026-12-08', 0])
  })

  test('tâche sans date : pas de pointe', () => {
    assert.equal(pointageTache({ duree: 5, avancement: 50 }, jour('2026-12-08')), null)
  })

  test('avancement hors bornes ramené à 0–100', () => {
    assert.deepEqual(pointe(pointageTache(avec(140), jour('2026-12-08'))), ['2026-12-12', 0])
  })
})

describe('sommetsLigneAvancement', () => {
  test('sans pointe : un trait droit du haut au bas', () => {
    assert.deepEqual(sommetsLigneAvancement(100, 0, 300, []), [[100, 0], [100, 300]])
  })

  test('chaque pointe part du haut de sa ligne et revient à son bas', () => {
    const sommets = sommetsLigneAvancement(100, 0, 300, [
      { x: 160, haut: 120, bas: 150 },
      { x: 40, haut: 30, bas: 60 },
    ])
    assert.deepEqual(sommets, [
      [100, 0],
      [100, 30], [40, 45], [100, 60],
      [100, 120], [160, 135], [100, 150],
      [100, 300],
    ])
  })

  test('une pointe sur la date du jour ne fait pas de détour', () => {
    assert.deepEqual(sommetsLigneAvancement(100, 0, 90, [{ x: 100.2, haut: 30, bas: 60 }]), [[100, 0], [100, 90]])
  })

  test('recopiable dans la page du PDF : aucune dépendance extérieure', () => {
    const copie = new Function(`return ${sommetsLigneAvancement.toString()}`)()
    assert.deepEqual(copie(10, 0, 50, [{ x: 30, haut: 10, bas: 20 }]), [[10, 0], [10, 10], [30, 15], [10, 20], [10, 50]])
  })
})
