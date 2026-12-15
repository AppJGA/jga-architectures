import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MARGE_DEFAUT, margeAdmissible, margeModifiable, depasseMarge, lotDepasseMarge,
  lotsAuDelaDeLaMarge, libelleMarge, lireMargeSaisie,
} from '../src/modules/chantier/financier/margeLogique.js'

test('marge de l’affaire : 15 % sans la migration, vide = pas de limite', () => {
  assert.equal(margeAdmissible({ nom: 'x' }), MARGE_DEFAUT)
  assert.equal(margeModifiable({ nom: 'x' }), false)
  assert.equal(margeAdmissible({ marge_plus_values_pct: '12.50' }), 12.5)
  assert.equal(margeAdmissible({ marge_plus_values_pct: null }), null)
  assert.equal(margeModifiable({ marge_plus_values_pct: null }), true)
  assert.equal(margeAdmissible(null), MARGE_DEFAUT)
})

test('dépassement : strictement au-delà, au centième près', () => {
  assert.equal(depasseMarge(15, 15), false)
  assert.equal(depasseMarge(15.004, 15), false)
  assert.equal(depasseMarge(15.01, 15), true)
  assert.equal(depasseMarge(-20, 15), false)
  assert.equal(depasseMarge(40, null), false)
})

test('lots au-delà de la marge : jamais le bloc sans lot ni un lot sans marché', () => {
  const lots = [
    { id: 'a', marche_base_ht: 100000, delta_pct: 17.3 },
    { id: 'b', marche_base_ht: 100000, delta_pct: 4 },
    { id: 'c', marche_base_ht: 0, delta_pct: 0 },
    { id: 'sans-lot', sansLot: true, marche_base_ht: 0, delta_pct: 99 },
  ]
  assert.deepEqual(lotsAuDelaDeLaMarge(lots, 15).map(l => l.id), ['a'])
  assert.equal(lotDepasseMarge(lots[0], 20), false)
  assert.deepEqual(lotsAuDelaDeLaMarge(lots, null), [])
})

test('libellé et saisie de la marge', () => {
  assert.equal(libelleMarge(15), '15 %')
  assert.equal(libelleMarge(12.5), '12,5 %')
  assert.equal(libelleMarge(null), 'aucune')
  assert.deepEqual(lireMargeSaisie('15'), { valeur: 15, erreur: null })
  assert.deepEqual(lireMargeSaisie(' 12,5 % '), { valeur: 12.5, erreur: null })
  assert.deepEqual(lireMargeSaisie(''), { valeur: null, erreur: null })
  assert.ok(lireMargeSaisie('0').erreur)
  assert.ok(lireMargeSaisie('120').erreur)
  assert.ok(lireMargeSaisie('abc').erreur)
})
