// Export PDF du suivi financier du chantier : onglets cochés, une feuille ou
// une par onglet, informations affichées, échappement. Données inventées.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import { buildTableau } from '../src/modules/chantier/financier/tableauLogique.js'
import { suiviSituations } from '../src/modules/chantier/financier/situationsLogique.js'
import {
  htmlSuiviFinancier, htmlApercuFinancier, ongletsRetenus, OPTIONS_DEFAUT,
} from '../src/modules/chantier/financier/exportFinancierPdf.js'

const LOTS = [
  { id: 'L1', numero: 1, nom: 'Démolition', ordre: 0, lot_entreprises: [{ id: 'LE1', montant_marche_ht: 10000, taux_tva: 1.1, garantie: 'retenue', retenue_pct: 5, entreprises: { raison_sociale: 'Entreprise <A>' } }] },
  { id: 'L2', numero: 2, nom: 'Gros œuvre', ordre: 1, lot_entreprises: [{ id: 'LE2', montant_marche_ht: 100000, garantie: 'caution', dgd_montant_ht: 101000, dgd_recu_le: '2026-11-03', entreprises: { raison_sociale: 'Entreprise B' } }] },
]
const LIGNES = [
  { id: 'a', lot_id: 'L1', categorie: 'aleas', statut: 'devis_valide', montant_ht: 1000, ordre: 0, intitule: 'Désamiantage complémentaire', reference: 'D-12', date_devis: '2026-09-30', numero_avenant: '1', commentaire: 'Validé en réunion' },
  { id: 'b', lot_id: 'L1', categorie: 'demande_mo', statut: 'refuse', montant_ht: 500, ordre: 1, intitule: 'Option refusée' },
]
const SOUS_TRAITANTS = [{ id: 'st1', lot_id: 'L2', nom: 'Sous-traitant C', montant_ht: 20000, ordre: 0 }]
const SITUATIONS = [{ id: 'S1', numero: 1, date: '2026-10-31' }, { id: 'S2', numero: 2 }]
const CASES = [
  { situation_id: 'S1', lot_id: 'L1', montant_ht: 6000 },
  { situation_id: 'S2', lot_id: 'L1', montant_ht: 2000, sans_retenue: true },
  { situation_id: 'S1', lot_id: 'L2', montant_ht: 50000 },
]

const tableau = buildTableau(LOTS, LIGNES, [], 1.2, SOUS_TRAITANTS)
const suivi = suiviSituations(tableau.lots, SITUATIONS, CASES, { avancements: [{ lot_id: 'L1', realise: 40 }] })
const BASE = {
  affaire: { nom: 'Maison & jardin', code_affaire: '2599-TST', moa_nom: 'Commune' },
  tableau, suivi, largeurMm: 420, hauteurMm: 297, origine: 'https://exemple.fr', dateEdition: '2026-12-11',
}
const tous = { marches: true, situations: true, fin: true }
const nbFeuilles = (html) => (html.match(/class="feuille"/g) ?? []).length

describe('onglets', () => {
  test('dans l’ordre de l’écran, situations et fin seulement avec la migration', () => {
    assert.deepEqual(ongletsRetenus({ fin: true, marches: true }), ['marches', 'fin'])
    assert.deepEqual(ongletsRetenus(tous, { situationsDisponibles: false }), ['marches'])
    assert.deepEqual(ongletsRetenus({}), [])
  })

  test('une feuille par onglet coché, ou une seule pour tout', () => {
    assert.equal(nbFeuilles(htmlSuiviFinancier({ ...BASE, onglets: tous })), 3)
    assert.equal(nbFeuilles(htmlSuiviFinancier({ ...BASE, onglets: tous, uneFeuille: true })), 1)
    assert.equal(nbFeuilles(htmlSuiviFinancier({ ...BASE, onglets: { situations: true } })), 1)
    assert.equal(nbFeuilles(htmlSuiviFinancier({ ...BASE, onglets: {} })), 0)
  })

  test('un onglet décoché n’apparaît pas', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: { marches: true, fin: true } })
    assert.match(html, /Marchés et travaux supplémentaires/)
    assert.match(html, /Fin de chantier/)
    assert.doesNotMatch(html, /Situations de travaux/)
  })
})

describe('contenu', () => {
  test('format de la page et en-tête de l’affaire', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: tous, largeurMm: 297, hauteurMm: 210 })
    assert.match(html, /@page \{ size: 297mm 210mm; margin: 10mm; \}/)
    assert.match(html, /Situation au 11\/12\/2026/)
    assert.match(html, /Référence : 2599-TST/)
    assert.match(html, /https:\/\/exemple\.fr\/Logo_JGA_Archi\.jpg/)
  })

  test('textes saisis échappés, HTML libre nettoyé', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: tous, texteEntete: '<p>Arrêté <b>au 30</b><script>x()</script></p>' })
    assert.match(html, /Maison &amp; jardin/)
    assert.match(html, /Entreprise &lt;A&gt;/)
    assert.match(html, /<b>au 30<\/b>/)
    assert.doesNotMatch(html, /x\(\)/)
  })

  test('situations : une colonne par situation, retenue et avancement', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: { situations: true } })
    assert.match(html, /Situation n°01<span class="ttc">31\/10\/2026/)
    assert.match(html, /Situation n°02/)
    assert.match(html, /sans retenue/)
    assert.match(html, /Avancement planning/)
    assert.match(html, /Retenue prélevée/)
  })

  test('fin de chantier : DGD, date de réception et solde', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: { fin: true } })
    assert.match(html, /03\/11\/2026/)
    assert.match(html, /DGD HT/)
    assert.match(html, /Caution bancaire/)
  })
})

describe('informations affichées', () => {
  const marches = (options) => htmlSuiviFinancier({ ...BASE, onglets: { marches: true }, options })

  test('par défaut, tout est montré', () => {
    const html = marches(OPTIONS_DEFAUT)
    assert.match(html, /class="cartes"/)
    assert.match(html, /Total TTC/)
    assert.match(html, /Désamiantage complémentaire/)
    assert.match(html, /Option refusée/)
    assert.match(html, /Av\. n°1 · Devis D-12 du 30\/09\/2026/)
    assert.match(html, /Validé en réunion/)
    assert.match(html, /Sous-traitant C/)
  })

  test('chaque case retire ce qu’elle désigne', () => {
    const html = marches({ chiffresCles: false, ttc: false, refuses: false, references: false, sousTraitants: false })
    assert.doesNotMatch(html, /class="cartes"/)
    assert.doesNotMatch(html, /Total TTC/)
    assert.doesNotMatch(html, /Option refusée/)
    assert.doesNotMatch(html, /Devis D-12/)
    assert.doesNotMatch(html, /Sous-traitant C/)
    assert.match(html, /Désamiantage complémentaire/)
  })

  test('sans le détail, une ligne par lot et ses totaux', () => {
    const html = marches({ detailLignes: false })
    assert.doesNotMatch(html, /Désamiantage complémentaire/)
    assert.match(html, /Avec travaux supplémentaires/)
  })

  test('situations : colonne « Marché HT », avance seulement si un lot en a une', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: { situations: true } })
    assert.match(html, /<th class="m">Marché HT<\/th><th class="m">Situation n°01/)
    assert.doesNotMatch(html, /Avance HT/)
    const lots = LOTS.map(l => l.id === 'L1' ? { ...l, lot_entreprises: [{ ...l.lot_entreprises[0], avance_ht: 1500 }] } : l)
    const t = buildTableau(lots, LIGNES, [], 1.2, SOUS_TRAITANTS)
    const avec = htmlSuiviFinancier({ ...BASE, tableau: t, suivi: suiviSituations(t.lots, SITUATIONS, CASES), onglets: { situations: true } })
    assert.match(avec, /<th class="m">Marché HT<\/th><th class="m">Avance HT<\/th><th class="m">Situation n°01/)
  })

  test('situations sans avancement ni retenue', () => {
    const html = htmlSuiviFinancier({ ...BASE, onglets: { situations: true }, options: { avancement: false, retenue: false } })
    assert.doesNotMatch(html, /Avancement planning/)
    assert.doesNotMatch(html, /Retenue prélevée/)
    assert.doesNotMatch(html, /sans retenue/)
  })
})

describe('impression et aperçu', () => {
  test('l’aperçu envoie sa mesure au lieu d’imprimer', () => {
    const apercu = htmlApercuFinancier({ ...BASE, onglets: tous })
    assert.match(apercu, /postMessage\(\{ apercuPlanning: true/)
    assert.doesNotMatch(apercu, /window\.print/)
    const impression = htmlSuiviFinancier({ ...BASE, onglets: tous })
    assert.match(impression, /window\.print/)
  })
})

describe('marge admissible des plus-values (migration 090)', () => {
  // Lot 1 : 1 000 € de travaux pour 10 000 € de marché, soit +10 %
  const avec = (marge, options) => htmlSuiviFinancier({
    ...BASE, onglets: { marches: true },
    affaire: { ...BASE.affaire, marge_plus_values_pct: marge }, options,
  })

  test('au-delà de la marge : % en orange et mention de la préfecture', () => {
    const html = avec(8)
    assert.match(html, /class="depasse"><svg class="pref"/)
    assert.match(html, /<tr class="prefecture">.*À faire passer en commission de préfecture/s)
    assert.match(html, /Marge admissible des plus-values : 8 % du marché de chaque lot/)
  })

  test('dans la marge, ou à égalité : rien', () => {
    for (const html of [avec(15), avec(10)]) {
      assert.doesNotMatch(html, /tr class="prefecture"/)
      assert.doesNotMatch(html, /class="depasse"/)
    }
  })

  test('la mention se décoche ; sans limite, ni mention ni note', () => {
    assert.doesNotMatch(avec(8, { prefecture: false }), /tr class="prefecture"/)
    const sansLimite = avec(null)
    assert.doesNotMatch(sansLimite, /tr class="prefecture"/)
    assert.doesNotMatch(sansLimite, /Marge admissible/)
  })

  test('sans la migration, la marge d’un marché public : 15 %', () => {
    assert.match(htmlSuiviFinancier({ ...BASE, onglets: { marches: true } }), /Marge admissible des plus-values : 15 %/)
  })
})

describe('plus-values et moins-values', () => {
  const mixte = buildTableau(LOTS, [
    { id: 'm', lot_id: 'L2', categorie: 'aleas', statut: 'devis_valide', montant_ht: 1500, moins_value_ht: 500, ordre: 0, intitule: 'Devis mixte' },
  ], [], 1.2)
  const html = (regroupees) => htmlSuiviFinancier({ ...BASE, tableau: mixte, onglets: { marches: true }, regroupees: { unique: false, ...regroupees } })
  // Titres « Net » des catégories (celui du %, regroupé par défaut, n'est pas compté)
  const entetesNet = (h) => (h.match(/<th class="c pm-debut">Net<\/th>/g) ?? []).length - 1

  test('séparées : la plus-value et la moins-value du même devis', () => {
    const h = html()
    assert.equal(entetesNet(h), 0)
    assert.match(h, /\+2[\s  ]000,00/)
    assert.match(h, /-500,00|−500,00/)
  })

  test('une catégorie regroupée : une colonne nette, comme à l’écran', () => {
    const h = html({ aleas: true })
    assert.equal(entetesNet(h), 1)
    assert.match(h, /<th colspan="1" class="cat pm-debut f-aleas">Aléas<\/th>/)
    assert.match(h, /\+1[\s  ]500,00/)
  })

  test('le % : une colonne nette par défaut, deux sur demande', () => {
    assert.match(html(), /<th colspan="1" class="cat pm-debut">%<\/th>/)
    const h = html({ pct: false })
    assert.match(h, /<th colspan="2" class="cat pm-debut">%<\/th>/)
    // Marché de 100 000 : +2 % de plus-values, −0,5 % de moins-values
    assert.match(h, /<td class="m pv">\+2,0[\s\u202f\u00a0]?%<\/td><td class="m mv">-0,5[\s\u202f\u00a0]?%<\/td>/)
  })

  test('sous le total : toutes catégories, séparées ou nettes', () => {
    assert.match(html(), /Travaux supplémentaires, toutes catégories.*Plus-values.*\+2[\s\u202f\u00a0]000,00.*Moins-values.*-500,00/s)
    const net = html({ cumul: true })
    assert.match(net, /toutes catégories.*Net<\/span> <span class="pv">\+1[\s\u202f\u00a0]500,00/s)
    assert.doesNotMatch(net, /cumul-libelle">Plus-values/)
  })
})

describe('présentation condensée (demande de l’agence, 2026-12-19)', () => {
  const ligne = (id, champs) => ({ id, lot_id: 'L2', categorie: 'aleas', statut: 'en_attente', montant_ht: 0, ordre: 0, intitule: id, ...champs })
  const t = buildTableau(LOTS, [
    ligne('Devis <détaillé>', {
      montant_ht: 3500, moins_value_ht: 1500, statut: 'devis_valide',
      detail: [{ intitule: 'Béton & acier', montant_ht: 5000, categorie: null }, { intitule: 'Coffrage', montant_ht: -1500, categorie: 'demande_mo' }],
    }),
    ligne('Devis simple', { montant_ht: 2000, categorie: 'adaptation_moe', ordre: 1 }),
  ], [], 1.2)
  const html = (regroupees, options) => htmlSuiviFinancier({ ...BASE, tableau: t, onglets: { marches: true }, regroupees, options })

  test('lot et entreprise ensemble, statut dans sa colonne, une colonne de travaux', () => {
    const h = html()
    assert.match(h, /<b>Lot 2 — Gros œuvre<\/b> <span class="entreprise">– Entreprise B<\/span>/)
    assert.match(h, /<td class="c"><span class="statut s-devis_valide">Devis validé<\/span><\/td>/)
    assert.match(h, /Travaux suppl\. HT/)
    assert.doesNotMatch(h, /− Moins/)
    assert.match(h, /1 à valider<br>1 à signer/)
  })

  test('chaque poste a sa ligne, son sens et la couleur de sa catégorie', () => {
    const h = html()
    assert.match(h, /– Béton &amp; acier<\/td><td><\/td>\s*<td class="m travaux pm-debut f-aleas">.*?aléa.*?<span class="pv">\+5[\s\u202f\u00a0]000,00/s)
    assert.match(h, /– Coffrage<\/td><td><\/td>\s*<td class="m travaux pm-debut f-demande_mo">.*?MO.*?<span class="mv">-1[\s\u202f\u00a0]500,00/s)
    assert.match(h, /total-devis"><span class="pv">\+3[\s\u202f\u00a0]500,00/)
  })

  test('sans le détail des devis, leurs montants restent sur leur ligne', () => {
    const h = html({}, { detailDevis: false })
    assert.doesNotMatch(h, /Coffrage/)
    assert.match(h, /f-demande_mo">.*?-1[\s\u202f\u00a0]500,00/s)
  })

  test('la légende donne le total de chaque catégorie', () => {
    assert.match(html(), /legende-cat f-aleas"><b>Aléa chantier<\/b>.*?\+5[\s\u202f\u00a0]000,00/s)
    assert.doesNotMatch(html({ unique: false }), /class="legende-cat/)
  })

  // Une rangée plus large que les autres ajoute une colonne vide au tableau
  test('toutes les rangées ont le même nombre de colonnes', () => {
    for (const regroupees of [{}, { pct: false }, { unique: false }, { unique: false, aleas: true, pct: false }]) {
      for (const ttc of [true, false]) {
        const h = html(regroupees, { ttc })
        const largeurs = [...h.matchAll(/<tr class="(?:base|ligne|poste|sous-total|cumul)[^"]*">(.*?)<\/tr>/gs)]
          .map(([, r]) => [...r.matchAll(/<td([^>]*)>/g)].reduce((n, [, a]) => n + Number(/colspan="(\d+)"/.exec(a)?.[1] ?? 1), 0))
        assert.ok(largeurs.length > 5)
        assert.equal(new Set(largeurs).size, 1, JSON.stringify({ regroupees, ttc, largeurs }))
      }
    }
  })
})
