// Détail d'un devis en postes (migration 099) : lecture, saisie, totaux par
// catégorie, fiche de travaux modificatifs et Excel. Données inventées.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import {
  detailLigne, totauxDetail, saisieDepuisDetail, postesDepuisMontants, lireSaisieDetail, posteVide, erreurSansDetail,
} from '../src/modules/chantier/financier/detailDevisLogique.js'
import { buildTableau } from '../src/modules/chantier/financier/tableauLogique.js'
import { suiviSituations } from '../src/modules/chantier/financier/situationsLogique.js'
import { classeurSuiviFinancier } from '../src/modules/chantier/financier/exportFinancierExcel.js'
import { payloadFtm, erreurFtm } from '../src/modules/chantier/ftm/payloadFtm.js'
import { ligneDeFtm } from '../src/modules/chantier/ftm/ligneFinanciereLogique.js'

const DETAIL = [
  { intitule: 'Béton', montant_ht: 5000, categorie: null },
  { intitule: 'Coffrage', montant_ht: -1500, categorie: 'demande_mo' },
]
const LIGNE = { id: 'd', lot_id: 'L1', categorie: 'aleas', statut: 'devis_valide', ordre: 0, intitule: 'Devis', montant_ht: 3500, moins_value_ht: 1500, detail: DETAIL }
const LOTS = [{ id: 'L1', numero: 1, nom: 'Gros œuvre', ordre: 0, lot_entreprises: [{ id: 'LE', montant_marche_ht: 100000, entreprises: { raison_sociale: 'Dupont' } }] }]

describe('lecture', () => {
  test('une catégorie nulle est celle du devis', () => {
    assert.deepEqual(detailLigne(LIGNE).map(p => p.categorie), ['aleas', 'demande_mo'])
    assert.deepEqual(detailLigne({ ...LIGNE, categorie: 'adaptation_moe' }).map(p => p.categorie), ['adaptation_moe', 'demande_mo'])
  })

  test('sans détail, ou détail en désaccord avec le montant : ignoré', () => {
    assert.deepEqual(detailLigne({ ...LIGNE, detail: null }), [])
    assert.deepEqual(detailLigne({ ...LIGNE, detail: [] }), [])
    assert.deepEqual(detailLigne({ montant_ht: 3500, categorie: 'aleas' }), [])
    assert.deepEqual(detailLigne({ ...LIGNE, montant_ht: 4000 }), [])
  })

  test('totaux au centime', () => {
    assert.deepEqual(totauxDetail([{ montant_ht: 0.1 }, { montant_ht: 0.2 }, { montant_ht: -0.05 }]), { plus: 0.3, moins: -0.05, net: 0.25 })
  })
})

describe('dans le tableau', () => {
  test('chaque poste compte dans sa catégorie, le total du lot est celui du devis', () => {
    const t = buildTableau(LOTS, [LIGNE], [], 1.2)
    assert.deepEqual(t.lots[0].plus_moins.aleas, { plus: 5000, moins: 0 })
    assert.deepEqual(t.lots[0].plus_moins.demande_mo, { plus: 0, moins: -1500 })
    assert.equal(t.lots[0].total_supplements_ht, 3500)
    assert.equal(t.totaux.total_general_ht, 103500)
  })

  test('devis non compté : ses postes non plus', () => {
    const t = buildTableau(LOTS, [{ ...LIGNE, comptee: false }], [], 1.2)
    assert.equal(t.lots[0].total_supplements_ht, 0)
  })
})

describe('saisie', () => {
  test('aller et retour sans perte', () => {
    const { detail, totaux, erreur } = lireSaisieDetail(saisieDepuisDetail(LIGNE), 'aleas')
    assert.equal(erreur, null)
    assert.deepEqual(detail, DETAIL)
    assert.equal(totaux.net, 3500)
  })

  test('un montant déjà saisi devient un poste par part', () => {
    assert.deepEqual(postesDepuisMontants(2000, 500).map(p => [p.sens, p.montant]), [['plus', '2000'], ['moins', '500']])
    assert.equal(postesDepuisMontants('', '').length, 1)
  })

  test('poste vide ignoré, poste incomplet signalé', () => {
    const plein = posteVide({ intitule: 'A', montant: '10' })
    assert.equal(lireSaisieDetail([plein, posteVide()], 'aleas').detail.length, 1)
    assert.match(lireSaisieDetail([plein, posteVide({ intitule: 'B' })], 'aleas').erreur, /montant/)
    assert.match(lireSaisieDetail([plein, posteVide({ montant: '5' })], 'aleas').erreur, /intitulé/)
    assert.ok(lireSaisieDetail([posteVide()], 'aleas').erreur)
  })

  test('base sans la migration 099', () => {
    assert.equal(erreurSansDetail({ code: 'PGRST204', message: "Could not find the 'detail' column of 'ftm' in the schema cache" }), true)
    assert.equal(erreurSansDetail({ code: 'PGRST204', message: "Could not find the 'moins_value_ht' column" }), false)
    assert.equal(erreurSansDetail(null), false)
  })
})

describe('fiche de travaux modificatifs', () => {
  const form = { lot_id: 'L1', origine: 'aleas', montant_travaux_ht: '12', sens_montant: 'plus' }

  test('détaillée : le montant est le total des postes, rien de l’écran n’est envoyé', () => {
    const p = payloadFtm({ ...form, postes: saisieDepuisDetail(LIGNE), avaitDetail: false })
    assert.equal(p.montant_travaux_ht, 3500)
    assert.deepEqual(p.detail, DETAIL)
    for (const cle of ['postes', 'avaitDetail', 'sens_montant']) assert.equal(cle in p, false)
  })

  test('non détaillée : la colonne n’est pas envoyée, sauf pour effacer un détail', () => {
    assert.equal('detail' in payloadFtm({ ...form, postes: [], avaitDetail: false }), false)
    const p = payloadFtm({ ...form, postes: [], avaitDetail: true })
    assert.equal(p.detail, null)
    assert.equal(p.montant_travaux_ht, 12)
  })

  test('un poste incomplet empêche l’enregistrement', () => {
    assert.match(erreurFtm({ ...form, postes: [posteVide({ intitule: 'x' })] }), /montant/)
    assert.equal(erreurFtm({ ...form, postes: saisieDepuisDetail(LIGNE) }), null)
  })

  test('sa ligne financière reprend le détail, seulement si la base a la colonne', () => {
    const fiche = { numero: 3, origine: 'aleas', lot_id: 'L1', montant_travaux_ht: 3500, detail: DETAIL }
    const l = ligneDeFtm(fiche, 'A')
    assert.deepEqual(l.detail, DETAIL)
    assert.equal(l.moins_value_ht, 1500)
    assert.equal(ligneDeFtm({ ...fiche, detail: null }, 'A').detail, null)
    const sans = ligneDeFtm({ numero: 3, montant_travaux_ht: 10 }, 'A')
    assert.equal('detail' in sans, false)
    assert.equal('moins_value_ht' in sans, false)
  })
})

describe('Excel', () => {
  const t = buildTableau(LOTS, [LIGNE], [], 1.2)
  const ws = classeurSuiviFinancier({ affaire: {}, tableau: t, suivi: suiviSituations(t.lots, [], []) }).Sheets['Suivi financier']
  const cellules = Object.entries(ws).filter(([k]) => !k.startsWith('!')).map(([, c]) => c)

  test('le devis et son total, puis un poste par rangée, aux couleurs du tableau', () => {
    assert.ok(cellules.some(c => c.v === '   – Béton'))
    const plus = cellules.find(c => c.v === 5000)
    const moins = cellules.find(c => c.v === -1500)
    assert.equal(plus.s.font.bold, true)
    assert.notEqual(plus.s.font.color.rgb, moins.s.font.color.rgb)
    assert.notEqual(plus.s.fill.fgColor.rgb, moins.s.fill.fgColor.rgb)
    assert.ok(cellules.some(c => c.v === 'Devis validé' && c.s.font.bold))
  })
})
