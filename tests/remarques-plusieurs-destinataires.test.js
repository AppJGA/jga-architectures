// Une remarque de compte rendu adressée à plusieurs destinataires (migration
// 096) : une seule remarque, affichée sous chaque lot et chaque membre de
// l'équipe qu'elle vise — à l'écran, en mode Visite et dans le PDF.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import {
  autresDestinataires, destinatairesDe, aPourDestinataire, champsAutresDestinataires,
  remarquesInvitees, destinatairesPlaces, groupesDestinataires, aussiPour, groupesDuFiltre,
} from '../src/modules/chantier/comptes-rendus/remarquesLogique.js'
import { destinatairesApresDepot, destinataireDe, depotUtile } from '../src/modules/chantier/comptes-rendus/glisserLogique.js'
import { passeFiltre, FILTRE_VIDE, preparerReprise } from '../src/modules/chantier/comptes-rendus/crLogique.js'
import { groupesVisite, filtreVisite } from '../src/modules/chantier/comptes-rendus/visiteLogique.js'
import { selectionnerSections, remarquesDesSections, definitionPdf } from '../src/modules/chantier/comptes-rendus/rapportLogique.js'

const LOTS = [
  { id: 'l2', numero: 2, nom: 'Gros œuvre' },
  { id: 'l5', numero: 5, nom: 'Plomberie' },
  { id: 'l7', numero: 7, nom: 'Électricité' },
]
const INTERLOS = [
  { id: 'i-moe', categorie: 'moe', prenom: 'Anne', nom: 'Martin', ordre: 1 },
  { id: 'i-fl', categorie: 'be', categorie_label: 'BET Fluides', prenom: 'Paul', nom: 'Roux', ordre: 2 },
]
const contexte = { lots: LOTS, interlocuteurs: INTERLOS }

const r = (id, champs = {}) => ({ id, description: `Remarque ${id}`, statut: 'a_faire', ...champs })

describe('autres destinataires', () => {
  test('sans doublon, sans le principal, clés invalides écartées', () => {
    const rem = r('a', {
      lot_id: 'l2',
      autres_destinataires: [{ cle: 'lot:l5', libelle: '05 - Plomberie' }, { cle: 'lot:l2' }, { cle: 'lot:l5' }, 'interlo:i-fl', { cle: 'n’importe' }, null],
    })
    assert.deepEqual(autresDestinataires(rem), [{ cle: 'lot:l5', libelle: '05 - Plomberie' }, { cle: 'interlo:i-fl', libelle: null }])
    assert.deepEqual(destinatairesDe(rem), ['lot:l2', 'lot:l5', 'interlo:i-fl'])
    assert.ok(aPourDestinataire(rem, 'lot:l5'))
    assert.ok(aPourDestinataire(rem, 'lot:l2'))
    assert.ok(!aPourDestinataire(rem, 'lot:l7'))
  })

  test('une remarque d’avant la migration n’en a aucun', () => {
    assert.deepEqual(autresDestinataires(r('a', { lot_id: 'l2' })), [])
  })

  test('champs écrits : titre du groupe, ancien nom gardé pour un lot supprimé', () => {
    const champs = champsAutresDestinataires('lot:l2', ['lot:l5', 'lot:l2', 'interlo:i-fl', 'lot:disparu', 'lot:l5'], contexte, [{ cle: 'lot:disparu', libelle: '09 - Sols' }])
    assert.deepEqual(champs, { autres_destinataires: [
      { cle: 'lot:l5', libelle: '05 - Plomberie' },
      { cle: 'interlo:i-fl', libelle: 'BET Fluides' },
      { cle: 'lot:disparu', libelle: '09 - Sols' },
    ] })
  })
})

describe('rangement sous chaque destinataire', () => {
  const multiple = r('m', { lot_id: 'l2', autres_destinataires: [{ cle: 'lot:l5' }, { cle: 'interlo:i-fl' }] })

  test('partie VII : sous son lot et sous l’autre lot, une copie par groupe', () => {
    const groupes = groupesDestinataires([multiple, r('b', { lot_id: 'l5' })], contexte, { type: 'entreprises' })
    assert.deepEqual(groupes.map((g) => [g.titre, g.remarques.map((x) => x.id)]), [
      ['02 - Gros œuvre', ['m']],
      ['05 - Plomberie', ['m', 'b']],
    ])
    assert.equal(groupes[1].remarques[0]._par, 'lot:l5', 'placée là par l’autre destinataire')
    assert.equal(groupes[0].remarques[0]._par, 'lot:l2')
  })

  test('partie VI : invitée sous le rôle du BE seulement', () => {
    const sections = [
      { id: 'VI', type_section: 'equipe', directRemarques: [] },
      { id: 'VII', type_section: 'entreprises', directRemarques: [multiple] },
    ]
    const invitees = remarquesInvitees(sections, 'equipe')
    assert.deepEqual(invitees.map((x) => x.id), ['m'])
    assert.equal(invitees[0]._invitee, true)
    assert.deepEqual(remarquesInvitees(sections, 'entreprises'), [], 'pas invitée chez elle')
    const groupes = groupesDestinataires(invitees, contexte, { type: 'equipe' })
    assert.deepEqual(groupes.map((g) => [g.titre, g.remarques.map((x) => x.id)]), [['BET Fluides', ['m']]])
    assert.deepEqual(destinatairesPlaces(invitees[0], 'equipe'), ['interlo:i-fl'])
  })

  test('deux personnes du même rôle : une seule fois sous le rôle', () => {
    const interlos = [...INTERLOS, { id: 'i-moe2', categorie: 'moe', prenom: 'Luc', nom: 'Bon', ordre: 3 }]
    const rem = r('x', { interlocuteur_id: 'i-moe', autres_destinataires: [{ cle: 'interlo:i-moe2' }] })
    const groupes = groupesDestinataires([rem], { lots: LOTS, interlocuteurs: interlos }, { type: 'equipe' })
    assert.deepEqual(groupes.map((g) => [g.titre, g.remarques.length]), [['Maître d’œuvre', 1]])
  })

  test('un autre destinataire supprimé depuis garde un groupe sous son nom recopié', () => {
    const rem = r('x', { lot_id: 'l2', autres_destinataires: [{ cle: 'lot:disparu', libelle: '09 - Sols' }] })
    const groupes = groupesDestinataires([rem], contexte, { type: 'entreprises' })
    assert.deepEqual(groupes.map((g) => g.titre), ['02 - Gros œuvre', '09 - Sols'])
  })

  test('« Aussi pour » : les autres groupes, pas celui où elle est affichée', () => {
    const [sousLot2, sousLot5] = groupesDestinataires([multiple], contexte, { type: 'entreprises' })
    assert.deepEqual(aussiPour(sousLot2.remarques[0], contexte), ['05 - Plomberie', 'BET Fluides'])
    assert.deepEqual(aussiPour(sousLot5.remarques[0], contexte), ['02 - Gros œuvre', 'BET Fluides'])
    assert.deepEqual(aussiPour(r('seule', { lot_id: 'l2', _groupe: 'lot:l2' }), contexte), [])
  })

  test('filtre « pour un lot » : seul son groupe reste', () => {
    const groupes = groupesDestinataires([multiple], contexte, { type: 'entreprises' })
    assert.deepEqual(groupesDuFiltre(groupes, 'lot:l5', contexte).map((g) => g.titre), ['05 - Plomberie'])
    assert.equal(groupesDuFiltre(groupes, '', contexte).length, 2)
  })
})

describe('filtre, reprise', () => {
  test('le filtre par destinataire trouve aussi les autres destinataires', () => {
    const rem = r('a', { lot_id: 'l2', autres_destinataires: [{ cle: 'interlo:i-fl' }] })
    const filtre = (destinataire) => ({ ...FILTRE_VIDE, destinataire })
    assert.ok(passeFiltre(rem, filtre('lot:l2')))
    assert.ok(passeFiltre(rem, filtre('interlo:i-fl')))
    assert.ok(!passeFiltre(rem, filtre('lot:l5')))
    assert.ok(!passeFiltre(rem, filtre('aucun')))
  })

  test('la reprise emporte les autres destinataires', () => {
    let n = 0
    const reprise = preparerReprise({
      sections: [{ id: 'S', numero_romain: 'VII', titre: 'Entreprises', ordre: 0, type_section: 'entreprises' }],
      remarques: [{ id: 'R', section_id: 'S', description: 'x', statut: 'a_faire', est_clos: false, ordre: 0, lot_id: 'l2', autres_destinataires: [{ cle: 'lot:l5', libelle: '05 - Plomberie' }] }],
      crId: 'CR2', affaireId: 'A', nouvelId: () => `n${++n}`,
    })
    assert.deepEqual(reprise.remarques[0].autres_destinataires, [{ cle: 'lot:l5', libelle: '05 - Plomberie' }])
  })
})

describe('glisser depuis un groupe', () => {
  const rem = r('m', { lot_id: 'l2', autres_destinataires: [{ cle: 'lot:l5' }] })

  test('seul le destinataire du groupe d’où part le geste est remplacé', () => {
    assert.deepEqual(destinatairesApresDepot({ ...rem, _par: 'lot:l5' }, 'lot:l7'), { principal: 'lot:l2', autres: ['lot:l7'] })
    assert.deepEqual(destinatairesApresDepot({ ...rem, _par: 'lot:l2' }, 'interlo:i-fl'), { principal: 'interlo:i-fl', autres: ['lot:l5'] })
  })

  test('une cible déjà destinataire absorbe la source', () => {
    assert.deepEqual(destinatairesApresDepot({ ...rem, _par: 'lot:l2' }, 'lot:l5'), { principal: 'lot:l5', autres: [] })
  })

  test('sans destinataire de départ, la cible devient le principal', () => {
    assert.deepEqual(destinatairesApresDepot(r('z'), 'lot:l7'), { principal: 'lot:l7', autres: [] })
  })

  test('le geste part du destinataire du groupe', () => {
    assert.equal(destinataireDe({ ...rem, _par: 'lot:l5' }), 'lot:l5')
    assert.equal(destinataireDe(rem), 'lot:l2')
    assert.ok(!depotUtile({ ...rem, _par: 'lot:l5' }, 'lot:l5'))
    assert.ok(depotUtile({ ...rem, _par: 'lot:l5' }, 'lot:l2'))
  })
})

describe('mode Visite', () => {
  const sections = [
    { id: 'VI', type_section: 'equipe', titre: 'Équipe', sousSections: [], directRemarques: [] },
    { id: 'VII', type_section: 'entreprises', titre: 'Entreprises', sousSections: [], directRemarques: [
      r('m', { lot_id: 'l2', autres_destinataires: [{ cle: 'lot:l5' }, { cle: 'interlo:i-fl' }] }),
    ] },
  ]

  test('la remarque apparaît sous chaque destinataire, comptée une fois par partie', () => {
    const groupes = groupesVisite(sections, filtreVisite('toutes'), '2026-12-18', contexte)
    const vi = groupes.find((g) => g.section.id === 'VI')
    const vii = groupes.find((g) => g.section.id === 'VII')
    assert.deepEqual(vi.sousGroupes.map((g) => g.titre), ['BET Fluides'])
    assert.deepEqual(vii.sousGroupes.map((g) => g.titre), ['02 - Gros œuvre', '05 - Plomberie'])
    assert.equal(vii.remarques.length, 1)
    assert.equal(vi.remarques.length, 1)
  })

  test('filtrée sur un lot : sous lui seul', () => {
    const groupes = groupesVisite(sections, filtreVisite('toutes', 'lot:l5'), '2026-12-18', contexte)
    assert.deepEqual(groupes.map((g) => [g.section.id, g.sousGroupes.map((sg) => sg.titre)]), [['VII', ['05 - Plomberie']]])
  })
})

describe('PDF', () => {
  // Remarque rangée chez l'équipe (BE principal) qui vise aussi le lot 05
  const sections = [
    { id: 'VI', type_section: 'equipe', numero_romain: 'VI', titre: 'Équipe', sousSections: [], directRemarques: [
      r('m', { interlocuteur_id: 'i-fl', description: 'Réseau EU à reprendre', autres_destinataires: [{ cle: 'lot:l5' }] }),
    ] },
    { id: 'VII', type_section: 'entreprises', numero_romain: 'VII', titre: 'Entreprises', sousSections: [], directRemarques: [
      r('b', { lot_id: 'l2', description: 'Enduit à reprendre' }),
    ] },
  ]
  const textes = (noeud, acc = []) => {
    if (typeof noeud === 'string') acc.push(noeud)
    else if (Array.isArray(noeud)) noeud.forEach((n) => textes(n, acc))
    else if (noeud && typeof noeud === 'object') for (const [cle, v] of Object.entries(noeud)) if (cle !== 'image') textes(v, acc)
    return acc
  }
  const base = {
    cr: { numero: 3, date_reunion: '2026-12-18', statut: 'emis', date_emission: '2026-12-18T10:00:00Z' },
    affaire: { nom: 'Mairie', code_affaire: 'MA-26' }, lots: LOTS, interlocuteurs: INTERLOS, presences: [],
  }

  test('rapport complet : sous le BE et sous le lot 05, avec « Aussi pour »', () => {
    const t = textes(definitionPdf({ ...base, sections: selectionnerSections(sections, {}), reglages: {} }).content)
    assert.equal(t.filter((x) => x === 'Réseau EU à reprendre').length, 2)
    assert.ok(t.includes('05 - Plomberie'))
    assert.ok(t.includes('Aussi pour : BET Fluides'))
    assert.ok(t.includes('Aussi pour : 05 - Plomberie'))
  })

  test('version du lot 05 : la remarque sous le lot seul, sans le reste', () => {
    const reglages = { destinataire: 'lot:l5' }
    const choisies = selectionnerSections(sections, reglages)
    assert.deepEqual(remarquesDesSections(choisies).map((x) => x.id), ['m'])
    assert.deepEqual(choisies.map((s) => s.id), ['VII'], 'la partie VI n’a rien pour le lot 05')
    const t = textes(definitionPdf({ ...base, sections: choisies, reglages }).content)
    assert.equal(t.filter((x) => x === 'Réseau EU à reprendre').length, 1)
    assert.ok(!t.includes('Enduit à reprendre'))
  })

  test('version du BE : sous lui, dans la partie VI', () => {
    const choisies = selectionnerSections(sections, { destinataire: 'interlo:i-fl' })
    assert.deepEqual(choisies.map((s) => s.id), ['VI'])
  })
})
