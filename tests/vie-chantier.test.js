// Vie du chantier (migration 098) : entrées sans destinataire, partie placée
// avant les remarques, numérotée seulement si elle a une entrée, jamais
// reprise à la visite suivante, imprimée dans le PDF.

process.env.TZ = 'Europe/Paris'

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import {
  champsEntree, entreePrete, texteEntree, entreesVieChantier, sansVieChantier, sectionVieChantier,
  assurerSectionVieChantier, STATUT_VIE_CHANTIER, TYPE_VIE_CHANTIER,
} from '../src/modules/chantier/comptes-rendus/vieChantierLogique.js'
import { ordonnerParties, numeroterParties, numerosParties } from '../src/modules/chantier/comptes-rendus/remarquesLogique.js'
import { preparerReprise, compterPointsEnCours, infosStatut } from '../src/modules/chantier/comptes-rendus/crLogique.js'
import { selectionnerSections, definitionPdf, REGLAGES_DEFAUT, mosaiquePhotos, modePhotosVie } from '../src/modules/chantier/comptes-rendus/rapportLogique.js'
import { groupesVisite, filtreVisite } from '../src/modules/chantier/comptes-rendus/visiteLogique.js'

const entree = (id, description, ordre = 0, extra = {}) => ({ id, description, ordre, statut: STATUT_VIE_CHANTIER, numero: null, sous_remarques: [], ...extra })
const vie = (entrees = []) => ({ id: 'SV', numero_romain: 'VI', titre: 'VIE DU CHANTIER', type_section: TYPE_VIE_CHANTIER, ordre: 2, sousSections: [], directRemarques: entrees })
const equipe = { id: 'S6', numero_romain: 'VI', titre: 'ÉQUIPE', type_section: 'equipe', ordre: 0, sousSections: [], directRemarques: [] }
const entreprises = (remarques = []) => ({ id: 'S7', numero_romain: 'VII', titre: 'ENTREPRISES', type_section: 'entreprises', ordre: 1, sousSections: [], directRemarques: remarques })

describe('entrées', () => {
  test('champs : ni destinataire, ni échéance, statut d’information non clos', () => {
    const c = champsEntree({ texte: '  Charpente   posée ', zoneId: 'Z1', avecZone: true, forme: { gras: true } })
    assert.deepEqual(c, {
      description: 'Charpente posée', statut: 'pour_memoire', est_clos: false, date_echeance: null,
      lot_id: null, interlocuteur_id: null, gras: true, zone_id: 'Z1',
    })
    assert.equal(infosStatut(c).clos, false)
    assert.notEqual(infosStatut(c).famille, 'rouge', 'jamais « à traiter »')
    assert.equal('zone_id' in champsEntree({ texte: 'x' }), false, 'sans zones dans l’affaire, la colonne n’est pas envoyée')
  })

  test('texte : une liste garde ses retours à la ligne', () => {
    assert.equal(texteEntree('  Logement témoin :  \nManque :\n  barre de douche\n\n\n\nVRD :   cour  '), 'Logement témoin :\nManque :\nbarre de douche\n\nVRD : cour')
    assert.equal(champsEntree({ texte: 'A\r\nB' }).description, 'A\nB')
  })

  test('une entrée peut n’être que des photos, pas vide', () => {
    assert.equal(entreePrete('', 2), true)
    assert.equal(entreePrete('Dalle coulée', 0), true)
    assert.equal(entreePrete('   ', 0), false)
  })

  test('liste : dans l’ordre de saisie, sans les suites', () => {
    const s = vie([entree('b', 'Deux', 2), entree('a', 'Un', 1), { id: 'x', parent_id: 'a', ordre: 0 }])
    assert.deepEqual(entreesVieChantier([equipe, s]).map((e) => e.id), ['a', 'b'])
    assert.deepEqual(entreesVieChantier(s).map((e) => e.id), ['a', 'b'])
    assert.deepEqual(entreesVieChantier([equipe]), [])
    assert.deepEqual(sansVieChantier([equipe, s]).map((x) => x.id), ['S6'])
  })

  test('section créée à la première entrée seulement', async () => {
    const creees = []
    const ops = { addSection: async (p) => { creees.push(p); return 'NEUVE' } }
    assert.equal(await assurerSectionVieChantier(ops, [equipe]), 'NEUVE')
    assert.equal(creees[0].type_section, 'vie_chantier')
    assert.equal(await assurerSectionVieChantier(ops, [equipe, vie()]), 'SV')
    assert.equal(creees.length, 1)
  })
})

describe('place et numéro de la partie', () => {
  test('avant les remarques, même créée après elles', () => {
    const ordre = ordonnerParties([{ id: 'G', type_section: 'general' }, equipe, entreprises(), vie()]).map((s) => s.id)
    assert.deepEqual(ordre, ['G', 'SV', 'S6', 'S7'])
  })

  test('avec une entrée : VI, et les remarques passent en VII / VIII', () => {
    const num = numeroterParties([vie([entree('a', 'Un')]), equipe, entreprises()], 5)
    assert.deepEqual(num.map((s) => s.numero_romain), ['VI', 'VII', 'VIII'])
    assert.deepEqual(numerosParties(num), { equipe: 'VII', entreprises: 'VIII' })
  })

  test('sans entrée : la numérotation habituelle ne bouge pas', () => {
    const num = numeroterParties([vie(), equipe, entreprises()], 5)
    assert.deepEqual(numerosParties(num), { equipe: 'VI', entreprises: 'VII' })
  })
})

test('reprise : la Vie du chantier repart à vide, photos comprises', () => {
  let n = 0
  const r = preparerReprise({
    sections: [vie(), { ...entreprises(), ordre: 1 }],
    remarques: [
      { id: 'V1', section_id: 'SV', description: 'Charpente posée', statut: 'pour_memoire', est_clos: false, ordre: 0 },
      { id: 'R1', section_id: 'S7', description: 'Raccorder la descente', statut: 'a_faire', est_clos: false, ordre: 0 },
    ],
    photos: [{ remarque_id: 'V1', chemin: 'a.webp' }, { remarque_id: 'R1', chemin: 'b.webp' }],
    crId: 'CR2', affaireId: 'AFF', nouvelId: () => `n${++n}`,
  })
  assert.deepEqual(r.sections.map((s) => s.type_section), ['entreprises'])
  assert.deepEqual(r.remarques.map((x) => x.description), ['Raccorder la descente'])
  assert.deepEqual(r.photos.map((p) => p.chemin), ['b.webp'])
})

test('liste des visites : une entrée ne compte pas dans les points en cours', () => {
  assert.equal(compterPointsEnCours([
    { numero: null, statut: 'pour_memoire', est_clos: false },
    { numero: 4, statut: 'a_faire', est_clos: false },
  ]), 1)
})

test('mode Visite : les filtres des remarques ne la voient pas', () => {
  const sections = sansVieChantier([vie([entree('a', 'Un')]), entreprises([{ id: 'R', numero: 1, description: 'x', statut: 'a_faire', lot_id: 'L1' }])])
  const groupes = groupesVisite(sections, filtreVisite('toutes'), '2026-12-18')
  assert.deepEqual(groupes.map((g) => g.section.id), ['S7'])
})

describe('PDF', () => {
  function textes(noeud, acc = []) {
    if (typeof noeud === 'string') acc.push(noeud)
    else if (Array.isArray(noeud)) noeud.forEach((x) => textes(x, acc))
    else if (noeud && typeof noeud === 'object') for (const [cle, v] of Object.entries(noeud)) if (cle !== 'image') textes(v, acc)
    return acc
  }
  const base = {
    cr: { numero: 5, date_reunion: '2026-12-18', statut: 'emis' },
    affaire: { nom: 'Groupe scolaire' },
    lots: [{ id: 'L1', numero: 1, nom: 'Gros œuvre' }], interlocuteurs: [], presences: [],
    zones: [{ id: 'Z1', nom: 'Bâtiment A' }],
  }
  const sections = numeroterParties([
    vie([entree('a', 'Charpente posée', 0, { zone_id: 'Z1' }), entree('b', '', 1)]),
    equipe,
    entreprises([{ id: 'R', numero: 1, description: 'Raccorder la descente', statut: 'a_faire', lot_id: 'L1', sous_remarques: [] }]),
  ], 5)

  test('réglage par défaut : imprimée, photos en mosaïque', () => {
    assert.equal(REGLAGES_DEFAUT.vieChantier, true)
    assert.equal(modePhotosVie(REGLAGES_DEFAUT.photosVie), 'mosaique')
    assert.equal(modePhotosVie('petites'), 'mosaique', 'ancien réglage')
    assert.equal(modePhotosVie('grandes'), 'grandes')
  })

  test('mosaïque : quatre carrés par ligne sur toute la largeur, la dernière complétée', () => {
    const photos = Array.from({ length: 6 }, (_, i) => ({ image: `img${i}`, legende: null }))
    const lignes = mosaiquePhotos(photos, 520)
    assert.equal(lignes.length, 2)
    assert.equal(lignes[0].columns.length, 4)
    assert.equal(lignes[1].columns.length, 4, 'cases vides pour garder la grille')
    const { image, width, height } = lignes[0].columns[0].stack[0]
    assert.equal(image, 'img0')
    assert.equal(width, height, 'carrée')
    assert.equal(Math.round(width * 4 + 6 * 3), 520)
    assert.equal(lignes[0].unbreakable, true)
  })

  test('avant les remarques, avec sa zone et ses photos', () => {
    const images = { photosVie: new Map([['b', [{ image: 'data:image/jpeg;base64,AA', legende: 'Toiture' }]]]) }
    const t = textes(definitionPdf({ ...base, sections: selectionnerSections(sections, {}), reglages: {}, images }).content).join(' | ')
    const iVie = t.indexOf('VIE DU CHANTIER')
    assert.ok(iVie >= 0)
    assert.ok(t.indexOf('VI  ') < iVie, 'numérotée VI')
    assert.ok(t.indexOf('Charpente posée') > iVie && t.indexOf('Charpente posée') < t.indexOf('Raccorder la descente'))
    assert.ok(t.includes('Bâtiment A'))
    assert.ok(t.includes('Toiture'), 'une entrée faite de photos seules s’imprime')
    assert.ok(t.includes('VIII  '), 'les entreprises en VIII')
  })

  test('décochée : absente, et les entreprises reprennent le VII', () => {
    const t = textes(definitionPdf({ ...base, sections: selectionnerSections(sections, { vieChantier: false }), reglages: { vieChantier: false } }).content).join(' | ')
    assert.ok(!t.includes('VIE DU CHANTIER'))
    assert.ok(!t.includes('Charpente posée'))
    assert.ok(t.includes('VII  ') && !t.includes('VIII  '))
  })

  test('version d’une entreprise : la Vie du chantier reste', () => {
    const choisies = selectionnerSections(sections, { destinataire: 'lot:L1', inclureGenerales: false })
    assert.equal(entreesVieChantier(sectionVieChantier(choisies)).length, 2)
  })
})
