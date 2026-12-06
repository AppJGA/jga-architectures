// Fin de chantier d'un lot (module OPR) : ce que les PV disent déjà, ce qui
// est saisi, ce qui manque.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { datesDesPv, lignesFinChantier, estComplet } from '../src/modules/chantier/opr/finChantierLogique.js'

const VISITES = [
  { id: 'V1', date_visite: '2027-03-01', type: 'opr' },
  { id: 'V2', date_visite: '2027-04-15', type: 'levee' },
  { id: 'V3', date_visite: '2027-05-02', type: 'levee' },
]
const PVS = [
  { lot_id: 'L1', visite_id: 'V1', type: 'public_propositions', champs: { date_effet: '2027-02-28', decision: 'sans_reserves' } },
  { lot_id: 'L1', visite_id: 'V1', type: 'public_decision', champs: { date_effet: '2027-03-01', decision: 'avec_reserves' } },
  { lot_id: 'L1', visite_id: 'V2', type: 'levee', champs: {} },
  { lot_id: 'L1', visite_id: 'V3', type: 'levee', champs: {} },
  { lot_id: 'L2', visite_id: 'V1', type: 'prive_reception', champs: { decision: 'sans_reserves' } },
]

describe('dates lues dans les PV', () => {
  test('la décision du MOA passe avant les propositions', () => {
    assert.deepEqual(datesDesPv(PVS, VISITES, 'L1'), { reception_date: '2027-03-01', reception_reserves: 'avec', levee_date: '2027-05-02' })
  })

  test('sans date d’effet : la date de la visite', () => {
    assert.deepEqual(datesDesPv(PVS, VISITES, 'L2'), { reception_date: '2027-03-01', reception_reserves: 'sans' })
  })

  test('aucun PV : rien', () => {
    assert.deepEqual(datesDesPv(PVS, VISITES, 'L9'), {})
  })
})

describe('lignes du tableau', () => {
  const LOTS = [{ id: 'L1', numero: 1, nom: 'A' }, { id: 'L2', numero: 2, nom: 'B' }]

  test('une saisie l’emporte sur le PV, le PV comble le reste', () => {
    const [l1] = lignesFinChantier(LOTS, [{ lot_id: 'L1', reception_date: '2027-03-05' }], PVS, VISITES)
    assert.deepEqual(l1.valeurs.reception_date, { valeur: '2027-03-05', deduite: false })
    assert.deepEqual(l1.valeurs.levee_date, { valeur: '2027-05-02', deduite: true })
    assert.deepEqual(l1.valeurs.doe_remis_le, { valeur: null, deduite: false })
  })

  test('complet : réception diffusée, levée diffusée s’il y avait des réserves, DOE diffusé', () => {
    const v = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, { valeur: x }]))
    assert.equal(estComplet(v({ reception_date: 'x', reception_diffusion: 'x', doe_diffusion_moa: 'x', reception_reserves: 'sans' })), true)
    assert.equal(estComplet(v({ reception_date: 'x', reception_diffusion: 'x', doe_diffusion_moa: 'x', reception_reserves: 'avec' })), false)
    assert.equal(estComplet(v({ reception_date: 'x', reception_diffusion: 'x', doe_diffusion_moa: 'x', reception_reserves: 'avec', levee_diffusion: 'x' })), true)
  })
})
