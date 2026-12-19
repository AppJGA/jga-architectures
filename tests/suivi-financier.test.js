// Tableau du suivi financier : où va chaque ligne, et ce que comptent les totaux.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { buildTableau, ligneComptee, plusMoinsValues, partsLigne, montantsDepuisParts, etatMontantsInitial, saisirMontant, colonnesTravaux, valeurCase, lireRegroupement, cumulPlusMoins, pourcentsPlusMoins, montantsCase, resteAFaire, libellesResteAFaire } from '../src/modules/chantier/financier/tableauLogique.js'

const lots = [
  { id: 'L1', numero: 1, nom: 'Gros œuvre', ordre: 0, lot_entreprises: [{ montant_marche_ht: 100000, entreprises: { raison_sociale: 'Dupont' } }] },
  // Marché non renseigné : le lot existe, son montant n'est pas encore saisi
  { id: 'L2', numero: 2, nom: 'Charpente', ordre: 1, lot_entreprises: [] },
]

const ligne = (id, champs) => ({ id, lot_id: null, categorie: 'aleas', statut: 'en_attente', montant_ht: 0, ordre: 0, intitule: id, ...champs })

describe('où va une ligne', () => {
  test('une ligne rejoint son lot', () => {
    const t = buildTableau(lots, [ligne('A', { lot_id: 'L1', montant_ht: 500 })], [], 1.2)
    assert.deepEqual(t.lots[0].lignes.map(l => l.id), ['A'])
  })

  test('un lot sans marché garde ses lignes et son total', () => {
    const t = buildTableau(lots, [ligne('B', { lot_id: 'L2', montant_ht: 3200 })], [], 1.2)
    const charpente = t.lots.find(l => l.id === 'L2')
    assert.deepEqual(charpente.lignes.map(l => l.id), ['B'])
    assert.equal(charpente.total_supplements_ht, 3200)
  })

  test('une ligne sans lot se range en fin de tableau, elle ne disparaît pas', () => {
    const t = buildTableau(lots, [ligne('C', { montant_ht: 1200 })], [], 1.2)
    const dernier = t.lots[t.lots.length - 1]
    assert.equal(dernier.sansLot, true)
    assert.deepEqual(dernier.lignes.map(l => l.id), ['C'])
  })

  test('et elle compte dans le total général', () => {
    const t = buildTableau(lots, [ligne('C', { montant_ht: 1200 })], [], 1.2)
    assert.equal(t.totaux.total_aleas_ht, 1200)
    assert.equal(t.totaux.total_general_ht, 100000 + 1200)
  })

  test('sans ligne orpheline, pas de bloc « sans lot »', () => {
    const t = buildTableau(lots, [ligne('A', { lot_id: 'L1' })], [], 1.2)
    assert.equal(t.lots.some(l => l.sansLot), false)
  })
})

describe('lien avec la fiche de travaux', () => {
  const fiche = { id: 'F1', numero: 12, ligne_financiere_id: 'A' }

  test('le numéro se lit depuis la fiche', () => {
    const t = buildTableau(lots, [ligne('A', { lot_id: 'L1' })], [fiche], 1.2)
    assert.equal(t.lots[0].lignes[0].ftm_numero, 12)
    assert.equal(t.lots[0].lignes[0].ftm_id, 'F1')
  })

  test('il se lit aussi depuis la ligne, si la fiche a perdu son lien', () => {
    const t = buildTableau(lots, [ligne('A', { lot_id: 'L1', ftm_id: 'F1' })], [{ id: 'F1', numero: 12 }], 1.2)
    assert.equal(t.lots[0].lignes[0].ftm_numero, 12)
  })

  test('une ligne saisie à la main n’affiche aucun numéro de fiche', () => {
    const t = buildTableau(lots, [ligne('A', { lot_id: 'L1' })], [], 1.2)
    assert.equal(t.lots[0].lignes[0].ftm_numero, undefined)
  })
})

describe('totaux', () => {
  test('une ligne refusée reste affichée mais ne compte pas', () => {
    const t = buildTableau(lots, [
      ligne('A', { lot_id: 'L1', montant_ht: 500 }),
      ligne('R', { lot_id: 'L1', montant_ht: 9000, statut: 'refuse' }),
    ], [], 1.2)
    assert.equal(t.lots[0].lignes.length, 2)
    assert.equal(t.lots[0].total_aleas_ht, 500)
  })

  test('une moins-value diminue le total', () => {
    const t = buildTableau(lots, [ligne('M', { lot_id: 'L1', categorie: 'demande_mo', montant_ht: -2000 })], [], 1.2)
    assert.equal(t.lots[0].total_mo_ht, -2000)
    assert.equal(t.totaux.total_general_ht, 98000)
  })
})

describe('ligne comptée ou non (case à cocher, migration 089)', () => {
  test('une ligne est comptée par défaut, même sans la colonne', () => {
    assert.equal(ligneComptee(ligne('A', {})), true)
    assert.equal(ligneComptee(ligne('A', { comptee: true })), true)
    assert.equal(ligneComptee(ligne('A', { comptee: null })), true)
  })

  test('décochée ou refusée, elle ne compte pas', () => {
    assert.equal(ligneComptee(ligne('A', { comptee: false })), false)
    assert.equal(ligneComptee(ligne('A', { statut: 'refuse' })), false)
  })

  test('deux devis au choix : seul celui coché pèse sur le lot', () => {
    const t = buildTableau(lots, [
      ligne('V1', { lot_id: 'L1', categorie: 'demande_mo', montant_ht: 47605.8 }),
      ligne('V2', { lot_id: 'L1', categorie: 'demande_mo', montant_ht: 126619, comptee: false }),
    ], [], 1.2)
    const go = t.lots[0]
    assert.deepEqual(go.lignes.map(l => l.id), ['V1', 'V2'], 'la ligne décochée reste affichée')
    assert.equal(go.total_mo_ht, 47605.8)
    assert.equal(go.total_lot_ht, 147605.8)
    assert.equal(t.totaux.total_supplements_ht, 47605.8)
  })

  test('une ligne sans lot décochée ne pèse pas non plus', () => {
    const t = buildTableau(lots, [ligne('C', { montant_ht: 1200, comptee: false })], [], 1.2)
    const sansLot = t.lots.find(l => l.sansLot)
    assert.deepEqual(sansLot.lignes.map(l => l.id), ['C'])
    assert.equal(sansLot.total_supplements_ht, 0)
  })
})

describe('plus-values et moins-values par catégorie', () => {
  test('une moins-value n’efface plus une plus-value : chacune a sa colonne', () => {
    const t = buildTableau(lots, [
      ligne('P', { lot_id: 'L1', categorie: 'demande_mo', montant_ht: 2000 }),
      ligne('M', { lot_id: 'L1', categorie: 'demande_mo', montant_ht: -2000 }),
    ], [], 1.2)
    assert.equal(t.lots[0].total_mo_ht, 0)
    assert.deepEqual(t.lots[0].plus_moins.demande_mo, { plus: 2000, moins: -2000 })
  })

  test('un aléa peut être une moins-value', () => {
    const pm = plusMoinsValues([ligne('A', { montant_ht: 800 }), ligne('B', { montant_ht: -300 })])
    assert.deepEqual(pm.aleas, { plus: 800, moins: -300 })
    assert.deepEqual(pm.adaptation_moe, { plus: 0, moins: 0 })
  })

  test('refusée ou décochée, une ligne ne compte ni en plus ni en moins', () => {
    const t = buildTableau(lots, [
      ligne('R', { lot_id: 'L1', montant_ht: -900, statut: 'refuse' }),
      ligne('D', { lot_id: 'L1', montant_ht: 700, comptee: false }),
    ], [], 1.2)
    assert.deepEqual(t.lots[0].plus_moins.aleas, { plus: 0, moins: 0 })
  })

  test('le total général additionne les lots, lignes sans lot comprises', () => {
    const t = buildTableau(lots, [
      ligne('A', { lot_id: 'L1', categorie: 'adaptation_moe', montant_ht: -400 }),
      ligne('B', { lot_id: 'L2', categorie: 'adaptation_moe', montant_ht: 1000 }),
      ligne('C', { categorie: 'adaptation_moe', montant_ht: -100 }),
    ], [], 1.2)
    assert.deepEqual(t.totaux.plus_moins.adaptation_moe, { plus: 1000, moins: -500 })
    assert.equal(t.totaux.total_adaptation_ht, 500)
  })
})

describe('un même devis, plus-value et moins-value', () => {
  test('les deux parts se relisent depuis le net et la part retirée', () => {
    assert.deepEqual(partsLigne({ montant_ht: 1500, moins_value_ht: 500 }), { plus: 2000, moins: -500 })
    // Net négatif : la moins-value l'emporte, la plus-value reste visible
    assert.deepEqual(partsLigne({ montant_ht: -300, moins_value_ht: 1000 }), { plus: 700, moins: -1000 })
  })

  test('sans part retirée, le signe du net décide, comme avant', () => {
    assert.deepEqual(partsLigne({ montant_ht: 800 }), { plus: 800, moins: 0 })
    assert.deepEqual(partsLigne({ montant_ht: -800, moins_value_ht: null }), { plus: 0, moins: -800 })
    assert.deepEqual(partsLigne({ montant_ht: 0 }), { plus: 0, moins: 0 })
  })

  test('l’écriture ne garde la part retirée que si la ligne a les deux', () => {
    assert.deepEqual(montantsDepuisParts(2000, 500), { montant_ht: 1500, moins_value_ht: 500 })
    assert.deepEqual(montantsDepuisParts(2000, ''), { montant_ht: 2000, moins_value_ht: null })
    assert.deepEqual(montantsDepuisParts('', 750.5), { montant_ht: -750.5, moins_value_ht: null })
    assert.deepEqual(montantsDepuisParts(0.1, 0.3), { montant_ht: -0.2, moins_value_ht: 0.3 })
  })

  test('chaque part va dans sa colonne, le total du lot reste le net', () => {
    const t = buildTableau(lots, [ligne('D', { lot_id: 'L1', categorie: 'adaptation_moe', montant_ht: 1500, moins_value_ht: 500 })], [], 1.2)
    assert.deepEqual(t.lots[0].plus_moins.adaptation_moe, { plus: 2000, moins: -500 })
    assert.equal(t.lots[0].total_adaptation_ht, 1500)
    assert.equal(t.lots[0].total_lot_ht, 101500)
  })
})

describe('catégorie regroupée en une colonne', () => {
  test('séparée par défaut, une colonne nette quand on la regroupe', () => {
    assert.deepEqual(colonnesTravaux({}).map(c => `${c.cat}:${c.sens}`), [
      'aleas:plus', 'aleas:moins', 'adaptation_moe:plus', 'adaptation_moe:moins', 'demande_mo:plus', 'demande_mo:moins',
    ])
    assert.deepEqual(colonnesTravaux({ adaptation_moe: true }).map(c => `${c.cat}:${c.sens}`), [
      'aleas:plus', 'aleas:moins', 'adaptation_moe:net', 'demande_mo:plus', 'demande_mo:moins',
    ])
  })

  test('la case nette additionne plus-value et moins-value', () => {
    const pm = { aleas: { plus: 2000, moins: -500 } }
    assert.equal(valeurCase(pm, 'aleas', 'net'), 1500)
    assert.equal(valeurCase(pm, 'aleas', 'moins'), -500)
    assert.equal(valeurCase(pm, 'demande_mo', 'plus'), 0)
  })

  test('un réglage mal formé revient au réglage de départ', () => {
    assert.deepEqual(lireRegroupement({ aleas: true, demande_mo: 'oui', autre: true }), { aleas: true, adaptation_moe: false, demande_mo: false, unique: true, cumul: false, pct: true })
    assert.deepEqual(lireRegroupement(null), { aleas: false, adaptation_moe: false, demande_mo: false, unique: true, cumul: false, pct: true })
  })

  test('le % est regroupé par défaut (net, comme avant), séparé sur demande', () => {
    assert.equal(lireRegroupement({}).pct, true)
    assert.equal(lireRegroupement({ pct: false }).pct, false)
  })
})

describe('toutes catégories', () => {
  const pm = { aleas: { plus: 1000, moins: -200 }, adaptation_moe: { plus: 0, moins: -800 }, demande_mo: { plus: 3000, moins: 0 } }

  test('plus-values et moins-values cumulées, et leur net', () => {
    assert.deepEqual(cumulPlusMoins(pm), { plus: 4000, moins: -1000, net: 3000 })
  })

  test('en % du marché de base, rien sans marché', () => {
    assert.deepEqual(pourcentsPlusMoins(pm, 100000), { plus: 4, moins: -1, net: 3 })
    assert.deepEqual(pourcentsPlusMoins(pm, 0), { plus: 0, moins: 0, net: 0 })
  })
})

describe('saisie des montants : deux champs saisis, le troisième calculé', () => {
  const saisir = (...gestes) => gestes.reduce((e, [c, v]) => saisirMontant(e, c, v), etatMontantsInitial(null))

  test('une seule part : le net la suit, comme avant', () => {
    const e = saisir(['plus', '2000'])
    assert.deepEqual([e.plus, e.moins, e.net], [2000, 0, 2000])
    assert.deepEqual(e.valeurs, { plus: '2000', moins: '', net: '2000' })
    const m = saisir(['moins', '750.5'])
    assert.equal(m.net, -750.5)
  })

  test('plus-value et moins-value : le net se calcule', () => {
    const e = saisir(['plus', '2000'], ['moins', '500'])
    assert.equal(e.valeurs.net, '1500')
    assert.deepEqual(e.calcules, ['net'])
  })

  test('net du devis puis une part : l’autre part se calcule', () => {
    const a = saisir(['net', '1000'], ['plus', '1500'])
    assert.deepEqual([a.plus, a.moins, a.net], [1500, 500, 1000])
    assert.equal(a.valeurs.moins, '500')
    const b = saisir(['net', '1000'], ['moins', '200'])
    assert.deepEqual([b.plus, b.moins], [1200, 200])
    const c = saisir(['net', '-300'], ['plus', '700'])
    assert.equal(c.moins, 1000)
  })

  test('net seul : une ligne d’un seul côté, selon son signe', () => {
    assert.deepEqual([saisir(['net', '800']).plus, saisir(['net', '800']).moins], [800, 0])
    assert.deepEqual([saisir(['net', '-800']).plus, saisir(['net', '-800']).moins], [0, 800])
  })

  test('les deux derniers champs touchés font foi', () => {
    // plus et moins saisis, puis on corrige le net : la plus-value suit
    const e = saisir(['plus', '2000'], ['moins', '500'], ['net', '1600'])
    assert.deepEqual([e.plus, e.moins, e.net], [2100, 500, 1600])
    assert.deepEqual(e.calcules, ['plus'])
  })

  test('un champ vidé ne fait plus foi', () => {
    const e = saisir(['net', '1000'], ['plus', '1500'], ['plus', ''])
    assert.deepEqual([e.plus, e.moins, e.net], [1000, 0, 1000])
    assert.equal(saisir(['plus', '10'], ['plus', '']).vide, true)
  })

  test('une part calculée négative est signalée', () => {
    assert.ok(saisir(['net', '1000'], ['plus', '500']).erreur)
    assert.ok(saisir(['net', '-1000'], ['moins', '500']).erreur)
    assert.equal(saisir(['net', '1000'], ['plus', '1000']).erreur, null)
  })

  test('au centime près', () => {
    assert.equal(saisir(['plus', '0.3'], ['net', '0.1']).moins, 0.2)
  })

  test('une ligne existante reprend ses deux parts, le net calculé', () => {
    const e = etatMontantsInitial({ montant_ht: 1500, moins_value_ht: 500 })
    assert.deepEqual(e.valeurs, { plus: '2000', moins: '500', net: '1500' })
    assert.deepEqual(etatMontantsInitial({ montant_ht: -400 }).valeurs, { plus: '', moins: '400', net: '-400' })
  })
})

describe('les trois catégories dans une seule colonne', () => {
  const pm = { aleas: { plus: 5000, moins: -1500 }, adaptation_moe: { plus: 0, moins: 0 }, demande_mo: { plus: 200, moins: 0 } }
  const unique = colonnesTravaux(lireRegroupement({}))

  test('c’est le réglage de départ, et il se sépare', () => {
    assert.deepEqual(unique, [{ cat: 'toutes', sens: 'unique' }])
    assert.equal(colonnesTravaux(lireRegroupement({ unique: false })).length, 6)
  })

  test('une ligne y écrit chaque part avec sa catégorie, un total son net', () => {
    assert.deepEqual(montantsCase(pm, unique[0]), [{ cat: 'aleas', v: 5000 }, { cat: 'aleas', v: -1500 }, { cat: 'demande_mo', v: 200 }])
    assert.deepEqual(montantsCase(pm, unique[0], { total: true }), [{ cat: null, v: 3700 }])
    assert.deepEqual(montantsCase(null, unique[0]), [])
  })

  test('séparées, une case vide le reste', () => {
    assert.deepEqual(montantsCase(pm, { cat: 'aleas', sens: 'moins' }), [{ cat: 'aleas', v: -1500 }])
    assert.deepEqual(montantsCase(pm, { cat: 'adaptation_moe', sens: 'plus' }), [])
  })
})

describe('ce qui reste à faire', () => {
  test('devis à valider et avenants à signer, lignes comptées seulement', () => {
    const t = buildTableau(lots, [
      ligne('A', { lot_id: 'L1' }), ligne('B', { lot_id: 'L2' }), ligne('C', { statut: 'devis_valide' }),
      ligne('D', { lot_id: 'L1', comptee: false }), ligne('E', { lot_id: 'L1', statut: 'avenant_signe' }),
    ], [], 1.2)
    assert.deepEqual(resteAFaire(t.lots), { aValider: 2, aSigner: 1 })
    assert.deepEqual(libellesResteAFaire(resteAFaire(t.lots)), ['2 à valider', '1 à signer'])
    assert.deepEqual(libellesResteAFaire({ aValider: 0, aSigner: 0 }), [])
  })
})
