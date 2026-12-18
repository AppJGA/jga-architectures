// Sous-tâches du planning de chantier (migration 093) : enveloppe de la mère,
// avancement pondéré, propagation dans les deux sens, lignes de la vue Détail
// et du pointage en visite.

process.env.TZ = 'Europe/Paris'

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import {
  tachesGenerales, enfantsParMere, enveloppe, avancementMere, avecMeresCalculees, enveloppesAJour,
  ecartOuvre, decalerDate, sousTacheParDefaut, lireDetail, ecrireDetail, lignesDetail, lignesAPointer,
  actionsTacheChantier, lienInterdit,
} from '../src/modules/chantier/planning/sousTaches.js'
import { avancementParLot } from '../src/modules/chantier/comptes-rendus/avancementLogique.js'
import { preparerImport } from '../src/modules/chantier/planning/importPlanning.js'
import { propagateAllDependencies, recalerEnveloppes } from '../src/modules/chantier/planning/propagation.js'

// Lundi 30 novembre 2026 → vendredi 11 décembre : 10 jours ouvrés
const MERE = { id: 1, nom: 'Gros œuvre', debut: '2026-11-30', duree: 10, avancement: 0, lot_id: 'L1', zone_id: 'Z1', parent_id: null }
const SA = { id: 2, nom: 'Coffrage', debut: '2026-11-30', duree: 3, avancement: 100, lot_id: 'L1', zone_id: 'Z1', parent_id: 1 }
const SB = { id: 3, nom: 'Coulage', debut: '2026-12-03', duree: 7, avancement: 0, lot_id: 'L1', zone_id: 'Z1', parent_id: 1 }
const AUTRE = { id: 4, nom: 'Charpente', debut: '2026-12-14', duree: 5, avancement: 0, lot_id: 'L2', zone_id: 'Z1', parent_id: null }
const TACHES = [MERE, SA, SB, AUTRE]

describe('hiérarchie', () => {
  test('le planning général écarte les sous-tâches', () => {
    assert.deepEqual(tachesGenerales(TACHES).map((t) => t.id), [1, 4])
  })

  test('sans colonne parent_id (base sans la 093), rien n’est écarté', () => {
    const anciennes = [{ id: 1 }, { id: 2 }]
    assert.equal(tachesGenerales(anciennes), anciennes)
  })

  test('sous-tâches rangées par date sous leur mère', () => {
    assert.deepEqual(enfantsParMere([SB, SA, MERE]).get(1).map((t) => t.id), [2, 3])
  })
})

describe('enveloppe et avancement de la mère', () => {
  test('du premier début à la fin de la dernière sous-tâche', () => {
    assert.deepEqual(enveloppe([SA, SB]), { debut: '2026-11-30', duree: 10 })
  })

  test('une fermeture traversée ne compte pas dans la durée', () => {
    const noel = [{ date_debut: '2026-12-07', date_fin: '2026-12-11', est_bloquante: true }]
    // Coulage de 7 jours à partir du jeudi 3 : 2 jours, la fermeture, 5 jours → vendredi 18
    assert.deepEqual(enveloppe([SA, SB], noel), { debut: '2026-11-30', duree: 10 })
  })

  test('avancement pondéré par la durée', () => {
    // 3 jours à 100 %, 7 jours à 0 % : 30 %
    assert.equal(avancementMere([SA, SB]), 30)
    assert.equal(avecMeresCalculees(TACHES).find((t) => t.id === 1).avancement, 30)
  })

  test('mères dont les dates ne suivent plus leurs sous-tâches', () => {
    assert.deepEqual(enveloppesAJour(TACHES), [])
    const decalee = { ...SB, debut: '2026-12-07' }
    assert.deepEqual(enveloppesAJour([MERE, SA, decalee]), [{ id: 1, debut: '2026-11-30', duree: 12 }])
  })
})

describe('écart en jours ouvrés', () => {
  test('du lundi au mercredi suivant : 7 jours ouvrés', () => {
    assert.equal(ecartOuvre('2026-11-30', '2026-12-09'), 7)
    assert.equal(ecartOuvre('2026-12-09', '2026-11-30'), -7)
    assert.equal(decalerDate('2026-12-03', 7), '2026-12-14')
  })
})

describe('nouvelle sous-tâche', () => {
  test('la première reprend toute la tâche', () => {
    assert.deepEqual(sousTacheParDefaut(MERE, []), { debut: '2026-11-30', duree: 10, nom: 'Gros œuvre' })
  })

  test('les suivantes commencent après la dernière', () => {
    assert.deepEqual(sousTacheParDefaut(MERE, [SA, SB]), { debut: '2026-12-14', duree: 5, nom: '' })
  })
})

describe('propagation', () => {
  test('une sous-tâche allongée allonge sa mère, qui décale la tâche liée', () => {
    const deps = [{ id: 'd1', source_tache_id: 1, cible_tache_id: 4, lag_jours: 1 }]
    const cascades = propagateAllDependencies({
      tasks: TACHES, segments: [], dependances: deps,
      changedType: 'task', changedId: 3, newDebut: '2026-12-03', newDuree: 9,
    })
    assert.deepEqual(cascades.get('task:1'), { type: 'task', id: 1, debut: '2026-11-30', duree: 12, enveloppe: true })
    assert.equal(cascades.get('task:4').debut, '2026-12-16')
  })

  test('une mère déplacée emporte ses sous-tâches', () => {
    const cascades = propagateAllDependencies({
      tasks: TACHES, segments: [], dependances: [],
      changedType: 'task', changedId: 1, newDebut: '2026-12-07', newDuree: 10,
    })
    assert.equal(cascades.get('task:2').debut, '2026-12-07')
    assert.equal(cascades.get('task:3').debut, '2026-12-10')
    // L'enveloppe tombe juste : la mère elle-même n'y figure pas
    assert.equal(cascades.has('task:1'), false)
  })

  test('une mère décalée par un lien emporte ses sous-tâches', () => {
    const avant = { id: 5, nom: 'Terrassement', debut: '2026-11-23', duree: 5, parent_id: null }
    const deps = [{ id: 'd1', source_tache_id: 5, cible_tache_id: 1, lag_jours: 1 }]
    const cascades = propagateAllDependencies({
      tasks: [avant, ...TACHES], segments: [], dependances: deps,
      changedType: 'task', changedId: 5, newDebut: '2026-11-25', newDuree: 5,
    })
    assert.equal(cascades.get('task:1').debut, '2026-12-02')
    assert.equal(cascades.get('task:2').debut, '2026-12-02')
    assert.equal(cascades.get('task:3').debut, '2026-12-07')
  })

  test('recalcul d’enveloppe sans déplacer les sous-tâches', () => {
    // Coffrage supprimé : la mère ne commence plus qu'avec le coulage
    const cascades = propagateAllDependencies({
      tasks: [MERE, SB, AUTRE], segments: [], dependances: [],
      changedType: 'task', changedId: 1, newDebut: '2026-12-03', newDuree: 7, deplacerSousTaches: false,
    })
    assert.equal(cascades.has('task:3'), false)
  })

  test('recaler toutes les enveloppes', () => {
    const decalee = { ...SB, debut: '2026-12-07' }
    assert.deepEqual([...recalerEnveloppes([MERE, SA, decalee]).values()], [
      { type: 'task', id: 1, debut: '2026-11-30', duree: 12, enveloppe: true },
    ])
  })
})

describe('vue Détail', () => {
  test('adresse lue et écrite', () => {
    assert.deepEqual(lireDetail('zone:Z1'), { type: 'zone', id: 'Z1' })
    assert.deepEqual(lireDetail('lot:sans'), { type: 'lot', id: null })
    assert.equal(lireDetail('n’importe quoi'), null)
    assert.equal(ecrireDetail({ type: 'lot', id: null }), 'lot:sans')
  })

  test('tâches de la zone, sous-tâches en retrait sous leur mère', () => {
    const rows = lignesDetail({
      tasks: TACHES, zones: [{ id: 'Z1', nom: 'Bâtiment A', couleur: '#123456' }], detail: { type: 'zone', id: 'Z1' },
    })
    assert.deepEqual(rows.map((r) => [r.type, r.task?.id ?? null, r.niveau ?? null, r.numero ?? null]), [
      ['header-zone', null, null, null],
      ['task-row', 1, 0, '01'],
      ['task-row', 2, 1, '01.1'],
      ['task-row', 3, 1, '01.2'],
      ['task-row', 4, 0, '02'],
    ])
    assert.equal(rows[0].displayName, 'Bâtiment A')
    assert.equal(rows[1].detaillee, true)
  })

  test('un lot : ses seules tâches', () => {
    const rows = lignesDetail({ tasks: TACHES, lots: [{ id: 'L2', nom: 'Charpente' }], detail: { type: 'lot', id: 'L2' } })
    assert.deepEqual(rows.filter((r) => r.type === 'task-row').map((r) => r.task.id), [4])
  })
})

describe('pointage en visite', () => {
  test('une tâche détaillée se déplie : on pointe ses sous-tâches', () => {
    const lignes = lignesAPointer([MERE, AUTRE], TACHES)
    assert.deepEqual(lignes.map((l) => [l.tache.id, l.niveau, l.calculee]), [
      [1, 0, true], [2, 1, false], [3, 1, false], [4, 0, false],
    ])
    assert.equal(lignes[0].tache.avancement, 30)
  })
})

describe('roue et liens', () => {
  test('une mère ne s’allonge ni ne se duplique, une sous-tâche ne se découpe pas', () => {
    assert.ok(!actionsTacheChantier({ mere: true }).includes('resize'))
    assert.ok(!actionsTacheChantier({ mere: true }).includes('dup'))
    assert.ok(actionsTacheChantier({ mere: true }).includes('soustache'))
    assert.ok(!actionsTacheChantier({ sousTache: true }).includes('soustache'))
    assert.ok(!actionsTacheChantier({ sousTache: true }).includes('segment'))
    assert.ok(actionsTacheChantier({}).includes('soustache'))
    assert.ok(!actionsTacheChantier({ disponible: false }).includes('soustache'))
  })

  test('une tâche ne se lie pas à ses propres sous-tâches', () => {
    assert.equal(lienInterdit(TACHES, 1, 2), true)
    assert.equal(lienInterdit(TACHES, 3, 1), true)
    assert.equal(lienInterdit(TACHES, 2, 3), false)
    assert.equal(lienInterdit(TACHES, 3, 4), false)
  })
})

describe('lecteurs du planning', () => {
  test('l’avancement d’un lot compte la mère seule, d’après ses sous-tâches', () => {
    // Mère enregistrée à 0 % (base pas encore à jour) : 3 j sur 10 faits = 30 %
    const [l1] = avancementParLot(TACHES, [{ id: 'L1', nom: 'GO' }, { id: 'L2', nom: 'Charpente' }], { date: '2026-11-30' })
    assert.equal(l1.taches, 1)
    assert.equal(l1.jours, 10)
    assert.equal(l1.realise, 30)
  })

  test('l’import d’un autre planning laisse les sous-tâches', () => {
    const plan = preparerImport({
      source: { taches: TACHES, segments: [], dependances: [], jalons: [], zones: [], lots: [] },
      existant: { taches: [], zones: [], lots: [] },
    })
    assert.deepEqual(plan.taches.map((t) => t.origine), [1, 4])
  })
})
