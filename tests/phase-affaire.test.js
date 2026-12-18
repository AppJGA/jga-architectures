// Phase d'une affaire : tuiles du tableau de bord et couleur du cadre.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { periodeAffaire, libellePhase, variablesPhase, phasesDuTableau, placerModulesSuiveurs } from '../src/affaire/phaseAffaire.js'
import { phases as manifeste, phasesPour } from '../src/modules/manifest.js'

test('étude jusqu’au DCE, chantier ensuite — une affaire livrée reste au chantier', () => {
  for (const p of ['esq', 'avp', 'pro', 'dce', 'pc', null, undefined]) assert.equal(periodeAffaire(p), 'etude', p)
  assert.equal(periodeAffaire('chantier'), 'chantier')
  assert.equal(periodeAffaire('livree'), 'chantier')
})

test('orange à l’étude, vert au chantier', () => {
  assert.equal(variablesPhase('avp')['--affaire-accent'], 'var(--jga-orange)')
  assert.equal(variablesPhase('chantier')['--affaire-accent'], 'var(--jga-green)')
  assert.equal(variablesPhase('livree')['--affaire-accent'], 'var(--jga-green)')
})

test('libellés courts, sans travestir une valeur inconnue', () => {
  assert.equal(libellePhase('pro'), 'Étude · PRO')
  assert.equal(libellePhase('livree'), 'Livrée')
  assert.equal(libellePhase('pc'), 'PC')
})

test('tuiles : la phase de l’affaire seulement, jamais un tableau vide', () => {
  const etude = { id: 'etude' }
  const chantier = { id: 'chantier' }
  assert.deepEqual(phasesDuTableau([etude, chantier], 'avp'), [etude])
  assert.deepEqual(phasesDuTableau([etude, chantier], 'chantier'), [chantier])
  assert.deepEqual(phasesDuTableau([etude, chantier], 'livree'), [chantier])
  assert.deepEqual(phasesDuTableau([chantier], 'esq'), [chantier], 'extérieur sur une affaire à l’étude')
})

test('pièces écrites et to-do list : une seule fois, sous la phase en cours de l’affaire', () => {
  const ids = (phases) => Object.fromEntries(phases.map((p) => [p.id, p.modules.map((m) => m.id)]))
  const etude = ids(placerModulesSuiveurs(manifeste, 'avp'))
  assert.ok(etude.etude.includes('pieces-ecrites') && etude.etude.includes('todo'))
  assert.ok(!etude.chantier.includes('pieces-ecrites') && !etude.chantier.includes('todo'))
  const chantier = ids(placerModulesSuiveurs(manifeste, 'livree'))
  assert.deepEqual(chantier.chantier.slice(-2), ['pieces-ecrites', 'todo'], 'à la fin de la phase chantier')
  assert.ok(!chantier.etude.includes('pieces-ecrites') && !chantier.etude.includes('todo'))
  const tous = Object.values(chantier).flat()
  assert.equal(tous.length, new Set(tous).size, 'aucun doublon')
})

test('extérieur : ni pièces écrites ni to-do list, rien ne bouge', () => {
  const vues = placerModulesSuiveurs(phasesPour(false), 'esq')
  assert.deepEqual(vues.map((p) => p.id), ['chantier'])
  assert.ok(!vues[0].modules.some((m) => m.suitPhase))
})
