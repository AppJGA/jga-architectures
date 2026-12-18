// Couleur d'un lot : la même au planning, dans « Entreprises et lots » et
// sous les remarques des visites (demande de l'agence, 2026-12-18).

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { PALETTE_LOTS, couleurLibre, teintePale, couleurDuLot } from '../src/shared/lots/couleursLots.js'
import { lotAffiche, fondRemarque, couleurGroupe } from '../src/modules/chantier/comptes-rendus/remarquesLogique.js'

describe('couleurs des lots', () => {
  test('teinte pâle opaque, mélangée au blanc', () => {
    assert.equal(teintePale('#000000', 0.1), 'rgb(230, 230, 230)')
    assert.equal(teintePale('#3b82f6', 0), 'rgb(255, 255, 255)')
    assert.equal(teintePale('#fff', 0.5), 'rgb(255, 255, 255)', 'forme courte acceptée')
    assert.equal(teintePale('rouge'), null)
    assert.equal(teintePale(null), null)
  })

  test('un nouveau lot prend une couleur qu’aucun autre n’a', () => {
    assert.equal(couleurLibre([]), PALETTE_LOTS[0])
    assert.equal(couleurLibre([{ couleur: PALETTE_LOTS[0].toUpperCase() }, { couleur: PALETTE_LOTS[1] }]), PALETTE_LOTS[2])
    const toutes = PALETTE_LOTS.map((couleur) => ({ couleur }))
    assert.ok(PALETTE_LOTS.includes(couleurLibre(toutes)), 'toutes prises : on recommence dans la palette')
  })

  test('couleur d’un lot seulement si elle est lisible', () => {
    assert.equal(couleurDuLot({ couleur: '#E05A1E' }), '#E05A1E')
    assert.equal(couleurDuLot({ couleur: '' }), null)
    assert.equal(couleurDuLot(null), null)
  })
})

describe('fond des remarques', () => {
  const lots = [{ id: 'l2', couleur: '#000000' }, { id: 'l5', couleur: '#ffffff' }]

  test('le lot du groupe où elle est affichée, sinon son lot principal', () => {
    const rem = { id: 'r', lot_id: 'l2', autres_destinataires: [{ cle: 'lot:l5' }] }
    assert.equal(lotAffiche(rem, lots).id, 'l2')
    assert.equal(lotAffiche({ ...rem, _par: 'lot:l5' }, lots).id, 'l5')
    assert.equal(fondRemarque(rem, lots), teintePale('#000000'))
  })

  test('une remarque à l’équipe, ou sans destinataire, reste blanche', () => {
    assert.equal(fondRemarque({ id: 'r', interlocuteur_id: 'i1' }, lots), null)
    assert.equal(fondRemarque({ id: 'r', lot_id: 'l2', _par: 'interlo:i1' }, lots), null, 'placée sous un BE')
    assert.equal(fondRemarque({ id: 'r' }, lots), null)
    assert.equal(fondRemarque({ id: 'r', lot_id: 'disparu' }, lots), null)
  })

  test('pastille du titre : seulement pour un groupe de lot', () => {
    assert.equal(couleurGroupe('lot:l2', lots), '#000000')
    assert.equal(couleurGroupe('role:BET Fluides', lots), null)
    assert.equal(couleurGroupe('aucun', lots), null)
  })
})
