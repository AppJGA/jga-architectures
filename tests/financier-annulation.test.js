// Retour en arrière des suppressions du suivi financier du chantier.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { empilerSuppression, devisAEffacer, libelleAnnulation, issueRetablissement } from '../src/modules/chantier/financier/annulationLogique.js'

const ligne = (id, champs = {}) => ({ id, intitule: `Ligne ${id}`, devis_chemin: null, ...champs })

describe('pile des suppressions', () => {
  test('la dernière supprimée est en fin de pile', () => {
    let { pile } = empilerSuppression([], ligne('A'))
    ;({ pile } = empilerSuppression(pile, ligne('B')))
    assert.deepEqual(pile.map(l => l.id), ['A', 'B'])
  })

  test('au-delà de la taille, les plus anciennes sortent', () => {
    let pile = []
    let sorties = []
    for (const id of ['A', 'B', 'C', 'D']) {
      const r = empilerSuppression(pile, ligne(id), 3)
      pile = r.pile
      sorties = sorties.concat(r.ecartees)
    }
    assert.deepEqual(pile.map(l => l.id), ['B', 'C', 'D'])
    assert.deepEqual(sorties.map(l => l.id), ['A'])
  })

  test('seuls les devis des lignes sorties sont à effacer', () => {
    assert.deepEqual(devisAEffacer([ligne('A', { devis_chemin: 'aff/devis/A/d.pdf' }), ligne('B')]), ['aff/devis/A/d.pdf'])
  })
})

describe('bouton et rétablissement', () => {
  test('le bouton nomme la dernière suppression', () => {
    assert.equal(libelleAnnulation([]), null)
    assert.equal(libelleAnnulation([ligne('A'), ligne('B', { intitule: 'Choix carrelage' })]), 'suppression de « Choix carrelage »')
  })

  test('réussi, ou déjà rétablie : la ligne sort de la pile sans message', () => {
    assert.deepEqual(issueRetablissement(null), { retirer: true, message: null })
    assert.deepEqual(issueRetablissement({ code: '23505' }), { retirer: true, message: null })
  })

  test('lot supprimé depuis : elle sort de la pile, avec un message', () => {
    const r = issueRetablissement({ code: '23503', message: 'fk' })
    assert.equal(r.retirer, true)
    assert.match(r.message, /lot a été supprimé/)
  })

  test('autre refus : elle reste dans la pile pour réessayer', () => {
    assert.deepEqual(issueRetablissement({ code: '08006', message: 'Pas de réseau' }), { retirer: false, message: 'Pas de réseau' })
  })
})
