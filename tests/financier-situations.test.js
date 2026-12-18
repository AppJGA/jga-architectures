// Suivi financier du chantier : TVA par lot, situations de travaux, retenue
// de garantie, DGD, et l'export Excel au format de l'agence. Données inventées.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'
import { createRequire } from 'node:module'

import { buildTableau } from '../src/modules/chantier/financier/tableauLogique.js'
import {
  tauxDuLot, lireTauxSaisi, libelleTva, prochainNumero, suiviSituations, lireMontantSaisi, libelleGarantie,
} from '../src/modules/chantier/financier/situationsLogique.js'

const require_ = createRequire(import.meta.url)
const XLSX = require_('xlsx-js-style')
const { classeurSuiviFinancier } = await import('../src/modules/chantier/financier/exportFinancierExcel.js')

const LOTS = [
  { id: 'L1', numero: 1, nom: 'Démolition', ordre: 0, lot_entreprises: [{ id: 'LE1', montant_marche_ht: 10000, taux_tva: 1.1, garantie: 'retenue', retenue_pct: 5, entreprises: { raison_sociale: 'Entreprise A' } }] },
  { id: 'L2', numero: 2, nom: 'Gros œuvre', ordre: 1, lot_entreprises: [{ id: 'LE2', montant_marche_ht: 100000, taux_tva: null, garantie: 'caution', retenue_pct: 5, dgd_montant_ht: 101000, entreprises: { raison_sociale: 'Entreprise B' } }] },
]
const LIGNES = [
  { id: 'a', lot_id: 'L1', categorie: 'aleas', statut: 'devis_valide', montant_ht: 1000, ordre: 0, intitule: 'Désamiantage complémentaire', reference: 'D-12', date_devis: '2026-09-30', numero_avenant: '1' },
  { id: 'b', lot_id: 'L1', categorie: 'demande_mo', statut: 'refuse', montant_ht: 500, ordre: 1, intitule: 'Refusé' },
]
const tableau = () => buildTableau(LOTS, LIGNES, [], 1.2, [{ id: 'st1', lot_id: 'L2', nom: 'Sous-traitant C', montant_ht: 20000, facture_cumule_ht: 5000, ordre: 0 }])

const SITUATIONS = [{ id: 'S2', numero: 2 }, { id: 'S1', numero: 1, date: '2026-10-31' }]
const CASES = [
  { situation_id: 'S1', lot_id: 'L1', montant_ht: 6000 },
  { situation_id: 'S2', lot_id: 'L1', montant_ht: 2000, sans_retenue: true },
  { situation_id: 'S1', lot_id: 'L2', montant_ht: 50000 },
]

describe('TVA par lot', () => {
  test('le taux du lot, à défaut celui de l’affaire', () => {
    assert.equal(tauxDuLot({ taux_tva: 1.1 }, 1.2), 1.1)
    assert.equal(tauxDuLot({ taux_tva: null }, 1.2), 1.2)
    assert.equal(tauxDuLot(null, 1.055), 1.055)
  })

  test('saisie d’un taux', () => {
    assert.equal(lireTauxSaisi('10'), 1.1)
    assert.equal(lireTauxSaisi('5,5 %'), 1.055)
    assert.equal(lireTauxSaisi(''), null)
    assert.equal(lireTauxSaisi('abc'), undefined)
    assert.equal(libelleTva(1.055), '5,5 %')
    assert.equal(libelleTva(1.2), '20 %')
  })

  test('le TTC de chaque lot suit son taux, le total les additionne', () => {
    const t = tableau()
    const l1 = t.lots.find(l => l.id === 'L1')
    assert.equal(l1.total_lot_ht, 11000) // la ligne refusée ne compte pas
    assert.ok(Math.abs(l1.total_lot_ttc - 12100) < 0.001)
    assert.ok(Math.abs(t.totaux.total_general_ttc - (12100 + 120000)) < 0.001)
  })

  test('les sous-traitants rejoignent leur lot', () => {
    const t = tableau()
    assert.deepEqual(t.lots.find(l => l.id === 'L2').sous_traitants.map(s => s.nom), ['Sous-traitant C'])
  })
})

describe('situations de travaux', () => {
  test('colonnes dans l’ordre, numéro suivant', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES)
    assert.deepEqual(s.colonnes.map(c => c.id), ['S1', 'S2'])
    assert.equal(prochainNumero(SITUATIONS), 3)
    assert.equal(prochainNumero([]), 1)
  })

  test('cumul, pourcentage et reste sur le marché actualisé', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES)
    const l1 = s.lignes.find(l => l.lot_id === 'L1')
    assert.equal(l1.cumul_ht, 8000)
    assert.equal(l1.marche_ht, 11000)
    assert.ok(Math.abs(l1.pct - (8000 / 11000) * 100) < 1e-9)
    assert.equal(l1.reste_ht, 3000)
    assert.equal(s.totaux.par_situation.S1.montant_ht, 56000)
  })

  test('retenue : 5 % du TTC, au taux du lot, sauf « sans retenue »', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES)
    const l1 = s.lignes.find(l => l.lot_id === 'L1')
    assert.equal(l1.montants.S1.retenue, 330) // 6000 × 1,1 × 5 %
    assert.equal(l1.montants.S2.retenue, 0)
    assert.equal(l1.retenue_totale, 330)
    assert.equal(l1.retenue_attendue, 605) // 11000 × 1,1 × 5 %
  })

  test('caution bancaire : aucune retenue', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES)
    const l2 = s.lignes.find(l => l.lot_id === 'L2')
    assert.equal(l2.retenue_totale, 0)
    assert.equal(l2.retenue_attendue, 0)
    assert.equal(libelleGarantie('caution'), 'Caution bancaire')
  })

  test('DGD : solde = DGD − situations', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES)
    const l2 = s.lignes.find(l => l.lot_id === 'L2')
    assert.equal(l2.solde_ht, 51000)
    assert.equal(s.lignes.find(l => l.lot_id === 'L1').solde_ht, null)
    assert.equal(s.totaux.dgd_ht, 101000)
  })

  test('écart avec l’avancement du planning', () => {
    const s = suiviSituations(tableau().lots, SITUATIONS, CASES, { avancements: [{ lot_id: 'L2', realise: 40 }] })
    const l2 = s.lignes.find(l => l.lot_id === 'L2')
    assert.equal(l2.avancement, 40)
    assert.equal(l2.ecart, 10) // 50 % facturé, 40 % fait
    assert.equal(s.lignes.find(l => l.lot_id === 'L1').ecart, null)
  })

  test('la ligne « Sans lot attribué » ne se facture pas', () => {
    const t = buildTableau(LOTS, [...LIGNES, { id: 'c', lot_id: null, categorie: 'aleas', statut: 'en_attente', montant_ht: 300, ordre: 0, intitule: 'x' }], [], 1.2)
    assert.equal(suiviSituations(t.lots, [], []).lignes.length, 2)
  })

  test('avance : comptée dans le cumul, sans retenue', () => {
    const lots = LOTS.map(l => l.id === 'L1' ? { ...l, lot_entreprises: [{ ...l.lot_entreprises[0], avance_ht: 1500 }] } : l)
    const t = buildTableau(lots, LIGNES, [], 1.2)
    assert.equal(t.lots.find(l => l.id === 'L1').avance_disponible, true)
    const s = suiviSituations(t.lots, SITUATIONS, CASES)
    const l1 = s.lignes.find(l => l.lot_id === 'L1')
    assert.equal(l1.avance_ht, 1500)
    assert.equal(l1.cumul_ht, 9500)
    assert.equal(l1.reste_ht, 1500)
    assert.ok(Math.abs(l1.pct - (9500 / 11000) * 100) < 1e-9)
    assert.equal(l1.retenue_totale, 330) // rien sur l'avance
    assert.equal(s.lignes.find(l => l.lot_id === 'L2').avance_ht, null)
    assert.equal(s.totaux.avance_ht, 1500)
    assert.equal(s.totaux.cumul_ht, 59500)
  })

  test('sans la migration 094, la fiche du marché ne porte pas l’avance', () => {
    assert.equal(tableau().lots.find(l => l.id === 'L1').avance_disponible, false)
  })

  test('saisie d’un montant', () => {
    assert.equal(lireMontantSaisi('12 345,678'), 12345.68)
    assert.equal(lireMontantSaisi(''), null)
    assert.equal(lireMontantSaisi('n/a'), undefined)
  })
})

describe('export Excel', () => {
  const classeur = () => {
    const t = tableau()
    return classeurSuiviFinancier({ affaire: { code_affaire: '0000-ABC', nom: 'Essai', moa_nom: 'MOA' }, tableau: t, suivi: suiviSituations(t.lots, SITUATIONS, CASES) })
  }
  const cellules = (ws) => Object.keys(ws).filter(k => !k.startsWith('!')).map(k => ws[k].v)

  test('une colonne par situation, dans l’ordre', () => {
    const ws = classeur().Sheets['Suivi financier']
    const entetes = cellules(ws).filter(v => typeof v === 'string' && v.startsWith('Situation n°'))
    assert.deepEqual(entetes, ['Situation n°01 du 31/10/2026 - Montant HT', 'Situation n°02 - Montant HT'])
  })

  test('les groupes du tableau de l’agence', () => {
    const v = cellules(classeur().Sheets['Suivi financier'])
    for (const g of ['IDENTITÉ ENTREPRISE', 'FINANCIER', 'SOUS-TRAITANT', 'TRAVAUX SUPPLÉMENTAIRES', 'SITUATIONS DE TRAVAUX', 'DGD', 'TOTAL HORS TAXES']) {
      assert.ok(v.includes(g), g)
    }
  })

  test('la ligne refusée n’est pas exportée, le devis porte sa date', () => {
    const v = cellules(classeur().Sheets['Suivi financier'])
    assert.ok(v.includes('D-12 du 30/09/2026'))
    assert.ok(!v.includes('Refusé'))
    assert.ok(v.includes(56000)) // total de la situation n°01
  })

  test('colonne de l’avance avant la première situation', () => {
    const ws = classeur().Sheets['Suivi financier']
    const entetes = Object.keys(ws).filter(k => !k.startsWith('!') && typeof ws[k].v === 'string')
    const col = (texte) => XLSX.utils.decode_cell(entetes.find(k => ws[k].v.startsWith(texte))).c
    assert.equal(col('Avance - Montant HT') + 1, col('Situation n°01'))
  })

  test('feuille lisible par SheetJS', () => {
    const wb = classeur()
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    const relu = XLSX.read(buf)
    assert.deepEqual(relu.SheetNames, ['Suivi financier'])
  })
})
