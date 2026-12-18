// Liste des affaires de Notion et rattachement à la création d'une affaire
// (src/shared/notion/affairesNotionLogique.js). Fiches et affaires inventées.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ficheAffaireDepuisPage, suffixeReference, codeDepuisReference, nomDepuisReference, phaseDepuisNotion,
  valeursDepuisNotion, referenceDepuisCode, rapprocherAffaires, filtrerLignes, comptesParFiltre,
  fichesDisponibles, correspondanceCreation, creationFicheValide, proprietesNouvelleFiche, memePage,
} from '../src/shared/notion/affairesNotionLogique.js'

const ID1 = '11111111-1111-1111-1111-111111111111'
const ID2 = '22222222-2222-2222-2222-222222222222'
const ID3 = '33333333-3333-3333-3333-333333333333'

const fiche = (id, reference, extra = {}) => ({
  id, url: null, reference, numero: /\d{4}/.exec(reference)?.[0] ?? null, moa: null, phases: [], statuts: [],
  associes: [], collaborateurs: [], fin: null, ...extra,
})

test('fiche lue depuis une page de la base des affaires', () => {
  const page = {
    id: ID1, url: 'https://www.notion.so/x', last_edited_time: '2026-12-01T10:00:00.000Z',
    properties: {
      'Référence': { title: [{ plain_text: '2618 - ' }, { plain_text: 'LVV' }] },
      "Maitre d'Ouvrage": { rich_text: [{ plain_text: 'Bailleur exemple' }] },
      Phase: { multi_select: [{ name: 'PRO' }, { name: 'DCE' }] },
      Statut: { multi_select: [{ name: 'En cours' }] },
      'Associé Resp.': { relation: [{ id: ID2 }] },
      Collaborateur: { relation: [{ id: ID3 }] },
      'Date de fin': { date: { start: '2027-01-15' } },
    },
  }
  assert.deepEqual(ficheAffaireDepuisPage(page), {
    id: ID1, url: 'https://www.notion.so/x', reference: '2618 - LVV', numero: '2618', moa: 'Bailleur exemple',
    phases: ['PRO', 'DCE'], statuts: ['En cours'], associes: [ID2], collaborateurs: [ID3], fin: '2027-01-15',
    modifieLe: '2026-12-01T10:00:00.000Z',
  })
  const vide = ficheAffaireDepuisPage({ id: ID2, properties: { 'Référence': { title: [{ plain_text: 'Brasserie Exemple' }] } } })
  assert.equal(vide.numero, null)
  assert.equal(vide.moa, null)
  assert.deepEqual(vide.phases, [])
})

test('code et nom tirés de la référence, au format du portail', () => {
  assert.equal(suffixeReference('2618 - LVV'), 'LVV')
  assert.equal(suffixeReference('2607-GENdarmerie'), 'GENdarmerie')
  assert.equal(suffixeReference('2503 PLAINE TONIQUE'), 'PLAINE TONIQUE')
  assert.equal(codeDepuisReference('2618 - LVV'), '2618-LVV')
  assert.equal(codeDepuisReference('2230 - MAGenta'), '2230-MAG')
  assert.equal(codeDepuisReference('2603 - ADApéi'), '2603-ADA')
  assert.equal(codeDepuisReference('2306 St NIZIER BCHX'), '2306-STN')
  assert.equal(codeDepuisReference('2626 - 148'), '2626-')
  assert.equal(codeDepuisReference('Brasserie Exemple'), '')
  assert.equal(nomDepuisReference('2618 - LVV'), '')
  assert.equal(nomDepuisReference('2503 PLAINE TONIQUE'), 'PLAINE TONIQUE')
})

test('phase du portail : la plus avancée des phases cochées dans Notion', () => {
  assert.equal(phaseDepuisNotion([]), 'esq')
  assert.equal(phaseDepuisNotion(['Faisabilité']), 'esq')
  assert.equal(phaseDepuisNotion(['PC', 'APD', 'DIA']), 'avp')
  assert.equal(phaseDepuisNotion(['PRO', 'DCE']), 'dce')
  assert.equal(phaseDepuisNotion(['EXE2', 'DOE']), 'chantier')
  assert.equal(phaseDepuisNotion(['DET', 'GPA']), 'livree')
  assert.equal(phaseDepuisNotion(['Urgent', 'A contractualiser']), 'esq')
})

test('valeurs remplies dans « Nouvelle affaire » : rien de vide', () => {
  assert.deepEqual(valeursDepuisNotion(fiche(ID1, '2618 - LVV', { moa: 'Bailleur', phases: ['PRO'] })),
    { notion_page_id: ID1, phase: 'pro', code_affaire: '2618-LVV', moa_nom: 'Bailleur' })
  assert.deepEqual(valeursDepuisNotion(fiche(ID2, '2503 PLAINE TONIQUE')),
    { notion_page_id: ID2, phase: 'esq', code_affaire: '2503-PLA', nom: 'PLAINE TONIQUE' })
})

test('référence d’une fiche créée par le portail', () => {
  assert.equal(referenceDepuisCode('2618-LVV'), '2618 - LVV')
  assert.equal(referenceDepuisCode('2634'), '2634')
  assert.equal(referenceDepuisCode('ABC'), 'ABC')
})

test('rapprochement : page liée d’abord, sinon le numéro ; rien ne disparaît', () => {
  const fiches = [fiche(ID1, '2618 - LVV'), fiche(ID2, '2620 - BOU'), fiche(ID3, 'Brasserie Exemple')]
  const affaires = [
    { id: 'a', code_affaire: '2618-LVV', nom: 'Logements' },
    { id: 'b', code_affaire: '2699-XYZ', nom: 'Hors Notion' },
    // Liée explicitement à la fiche sans numéro
    { id: 'c', code_affaire: '2700-BRA', nom: 'Brasserie', notion_page_id: ID3.replace(/-/g, '') },
  ]
  const lignes = rapprocherAffaires(fiches, affaires)
  const etats = Object.fromEntries(lignes.map((l) => [l.cle, [l.etat, l.affaire?.id ?? null]]))
  assert.deepEqual(etats, {
    [`n:${ID1}`]: ['portail', 'a'], [`n:${ID2}`]: ['notion', null], [`n:${ID3}`]: ['portail', 'c'], 'a:b': ['portail-seul', 'b'],
  })
  // Numéros les plus récents d'abord, sans numéro à la fin
  assert.deepEqual(lignes.map((l) => l.numero), ['2699', '2620', '2618', null])
  assert.deepEqual(comptesParFiltre(lignes), { toutes: 4, notion: 1, portail: 2, 'portail-seul': 1 })
})

test('une affaire liée à une autre fiche ne se rapproche pas par le numéro', () => {
  const fiches = [fiche(ID1, '2618 - LVV'), fiche(ID2, '2618 - LVV bis')]
  const affaires = [{ id: 'a', code_affaire: '2618-LVV', notion_page_id: ID2 }]
  const lignes = rapprocherAffaires(fiches, affaires)
  assert.equal(lignes.find((l) => l.fiche?.id === ID1).etat, 'notion')
  assert.equal(lignes.find((l) => l.fiche?.id === ID2).affaire.id, 'a')
})

test('recherche sans majuscules ni accents, chaque mot', () => {
  const lignes = rapprocherAffaires([fiche(ID1, '2618 - LVV', { moa: 'Société Exemple' }), fiche(ID2, '2620 - BOU')], [])
  assert.equal(filtrerLignes(lignes, 'toutes', 'societe').length, 1)
  assert.equal(filtrerLignes(lignes, 'toutes', '2618 lvv').length, 1)
  assert.equal(filtrerLignes(lignes, 'portail', '').length, 0)
  assert.deepEqual(fichesDisponibles([fiche(ID1, '2618 - LVV'), fiche(ID2, '2620 - BOU')], [{ id: 'a', code_affaire: '2618-ABC' }]).map((f) => f.id), [ID2])
})

test('création : doublon du portail, rattachement, fiche à créer', () => {
  const fiches = [fiche(ID1, '2618 - LVV'), fiche(ID2, '2620 - BOU')]
  const affaires = [{ id: 'a', code_affaire: '2618-LVV' }]
  // Numéro déjà dans le portail
  const c1 = correspondanceCreation({ code: '2618-XYZ', fiches, affaires })
  assert.equal(c1.doublon.id, 'a')
  // Même numéro qu'une fiche Notion : rattachée d'office
  const c2 = correspondanceCreation({ code: '2620-BOU', fiches, affaires })
  assert.equal(c2.doublon, null)
  assert.equal(c2.fiche.id, ID2)
  assert.equal(c2.creerFiche, false)
  // Ni portail ni Notion : la fiche sera créée
  const c3 = correspondanceCreation({ code: '2634-NEW', fiches, affaires })
  assert.deepEqual([c3.doublon, c3.fiche, c3.creerFiche], [null, null, true])
  // Notion pas lu : rien n'est créé (on ne sait pas s'il y a déjà une fiche)
  assert.equal(correspondanceCreation({ code: '2634-NEW', fiches: null, affaires }).creerFiche, false)
  // Fiche choisie déjà liée à une affaire du portail
  const c4 = correspondanceCreation({ code: '2640-AAA', choisie: fiches[1], fiches, affaires: [{ id: 'z', code_affaire: '2599-ZZZ', notion_page_id: ID2 }] })
  assert.equal(c4.doublon.id, 'z')
})

test('demande de création de fiche contrôlée', () => {
  assert.equal(creationFicheValide({ reference: '2634 - NEW', moa: 'Commune' }), true)
  assert.equal(creationFicheValide({ reference: '2634 - NEW' }), true)
  assert.equal(creationFicheValide({ reference: 'Sans numéro' }), false)
  assert.equal(creationFicheValide({ reference: '' }), false)
  assert.equal(creationFicheValide({ reference: '2634', moa: 12 }), false)
  assert.equal(creationFicheValide(null), false)
  assert.deepEqual(proprietesNouvelleFiche({ reference: ' 2634 - NEW ', moa: '' }), {
    'Référence': { title: [{ type: 'text', text: { content: '2634 - NEW' } }] },
  })
  assert.ok(proprietesNouvelleFiche({ reference: '2634', moa: 'Commune' })["Maitre d'Ouvrage"])
  assert.equal(memePage(ID1, ID1.replace(/-/g, '').toUpperCase()), true)
  assert.equal(memePage(null, ID1), false)
})
