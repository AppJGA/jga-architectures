// Module Documents : dossiers, rangement des plans et des documents.

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'

import {
  DOSSIER_PLANS, contenuDossier, effectifs, filAriane, depot, destinations, motifNomDossier,
  nomDocumentPropose, genreDocument, lisibleDansApp, refusFichier, cheminDocument,
  cheminsDocumentsAGarder, copiesPerimees, trierParNom, dossierValide, estCotePlans,
  MOTIF_PLAN_HORS_PLANS, MOTIF_DOCUMENT_DANS_PLANS, TAILLE_MAX_DOCUMENT,
} from '../src/modules/chantier/documents/documentsLogique.js'

const dossiers = [
  { id: 'D1', nom: 'Fiches produits', dans_plans: false },
  { id: 'D2', nom: 'Attestations', dans_plans: false },
  { id: 'S1', nom: 'Plans structure', dans_plans: true },
  { id: 'S2', nom: 'Plans fluides', dans_plans: true },
]
const plans = [
  { id: 'P1', nom: 'RDC', ordre: 2, dossier_id: null },
  { id: 'P2', nom: 'R+1', ordre: 1, dossier_id: null },
  { id: 'P3', nom: 'Fondations', ordre: 0, dossier_id: 'S1' },
]
const documents = [
  { id: 'A', nom: 'Lot 10 – fiche', dossier_id: 'D1' },
  { id: 'B', nom: 'lot 2 – fiche', dossier_id: 'D1' },
  { id: 'C', nom: 'Décennale', dossier_id: 'D2' },
  { id: 'E', nom: 'Kbis', dossier_id: null },
]
const tout = { dossiers, plans, documents }

describe('contenu d’un dossier', () => {
  test('racine : dossiers libres triés par nom, documents hors dossier', () => {
    const c = contenuDossier(tout, null)
    assert.deepEqual(c.dossiers.map((d) => d.id), ['D2', 'D1'])
    assert.deepEqual(c.documents.map((d) => d.id), ['E'])
    assert.deepEqual(c.plans, [])
  })

  test('« Plans » : ses sous-dossiers et les plans hors sous-dossier, dans l’ordre du jeu', () => {
    const c = contenuDossier(tout, DOSSIER_PLANS)
    assert.deepEqual(c.dossiers.map((d) => d.id), ['S2', 'S1'])
    assert.deepEqual(c.plans.map((p) => p.id), ['P2', 'P1'])
    assert.deepEqual(c.documents, [])
  })

  test('un dossier libre : ses documents, « Lot 2 » avant « Lot 10 » sans tenir compte des majuscules', () => {
    assert.deepEqual(contenuDossier(tout, 'D1').documents.map((d) => d.id), ['B', 'A'])
    assert.deepEqual(contenuDossier(tout, 'S1').plans.map((p) => p.id), ['P3'])
  })

  test('un dossier disparu ne montre rien et n’est plus valide', () => {
    assert.deepEqual(contenuDossier(tout, 'X'), { dossiers: [], plans: [], documents: [] })
    assert.equal(dossierValide(dossiers, 'X'), false)
    assert.equal(dossierValide(dossiers, null), true)
    assert.equal(dossierValide(dossiers, DOSSIER_PLANS), true)
  })

  test('effectifs : « Plans » compte tous les plans, chaque dossier les siens', () => {
    const n = effectifs(tout)
    assert.equal(n.get(DOSSIER_PLANS), 3)
    assert.equal(n.get('S1'), 1)
    assert.equal(n.get('D1'), 2)
    assert.equal(n.get('S2'), 0)
  })

  test('tri par nom', () => {
    assert.deepEqual(trierParNom([{ nom: 'b' }, { nom: 'A' }, { nom: 'Écran' }]).map((d) => d.nom), ['A', 'b', 'Écran'])
  })
})

describe('fil d’Ariane', () => {
  test('racine, Plans, sous-dossier de Plans, dossier libre', () => {
    assert.deepEqual(filAriane(dossiers, null).map((f) => f.nom), ['Documents'])
    assert.deepEqual(filAriane(dossiers, DOSSIER_PLANS).map((f) => f.id), [null, DOSSIER_PLANS])
    assert.deepEqual(filAriane(dossiers, 'S1').map((f) => f.nom), ['Documents', 'Plans', 'Plans structure'])
    assert.deepEqual(filAriane(dossiers, 'D2').map((f) => f.nom), ['Documents', 'Attestations'])
  })
})

describe('glisser-déposer', () => {
  test('un plan se range dans « Plans » ou un de ses sous-dossiers, jamais ailleurs', () => {
    const plan = { sorte: 'plan', dossier_id: null }
    assert.deepEqual(depot(plan, 'S1', dossiers), { ok: true, dossierId: 'S1', inchange: false })
    assert.deepEqual(depot({ ...plan, dossier_id: 'S1' }, DOSSIER_PLANS, dossiers), { ok: true, dossierId: null, inchange: false })
    assert.deepEqual(depot(plan, 'D1', dossiers), { ok: false, motif: MOTIF_PLAN_HORS_PLANS })
    assert.deepEqual(depot(plan, null, dossiers), { ok: false, motif: MOTIF_PLAN_HORS_PLANS })
  })

  test('un document n’entre pas dans « Plans »', () => {
    const doc = { sorte: 'document', dossier_id: 'D1' }
    assert.deepEqual(depot(doc, DOSSIER_PLANS, dossiers), { ok: false, motif: MOTIF_DOCUMENT_DANS_PLANS })
    assert.deepEqual(depot(doc, 'S2', dossiers), { ok: false, motif: MOTIF_DOCUMENT_DANS_PLANS })
    assert.deepEqual(depot(doc, null, dossiers), { ok: true, dossierId: null, inchange: false })
    assert.deepEqual(depot(doc, 'D1', dossiers), { ok: true, dossierId: 'D1', inchange: true })
  })

  test('cible disparue ou dossier glissé : refus', () => {
    assert.equal(depot({ sorte: 'document' }, 'X', dossiers).ok, false)
    assert.equal(depot({ sorte: 'dossier' }, 'D1', dossiers).ok, false)
  })

  test('côté Plans', () => {
    assert.equal(estCotePlans(dossiers, DOSSIER_PLANS), true)
    assert.equal(estCotePlans(dossiers, 'S2'), true)
    assert.equal(estCotePlans(dossiers, 'D1'), false)
    assert.equal(estCotePlans(dossiers, null), false)
  })

  test('menu « Déplacer vers… » : les seules destinations permises, l’actuelle marquée', () => {
    const pourPlan = destinations({ sorte: 'plan', dossier_id: 'S1' }, dossiers)
    assert.deepEqual(pourPlan.map((d) => [d.cible, d.actuel]), [[DOSSIER_PLANS, false], ['S2', false], ['S1', true]])
    assert.equal(pourPlan[2].nom, 'Plans › Plans structure')
    const pourDoc = destinations({ sorte: 'document', dossier_id: null }, dossiers)
    assert.deepEqual(pourDoc.map((d) => [d.cible, d.actuel]), [[null, true], ['D2', false], ['D1', false]])
  })
})

describe('noms', () => {
  test('dossier : vide, réservé, doublon du même côté seulement', () => {
    assert.equal(motifNomDossier('  ', dossiers), 'Donnez un nom au dossier.')
    assert.equal(motifNomDossier('plans', dossiers), '« Plans » est réservé au dossier des plans.')
    assert.equal(motifNomDossier('Plans', dossiers, { dansPlans: true }), null)
    assert.equal(motifNomDossier('ATTESTATIONS', dossiers), 'Un dossier porte déjà ce nom.')
    assert.equal(motifNomDossier('Attestations', dossiers, { dansPlans: true }), null)
    assert.equal(motifNomDossier('Attestations', dossiers, { sauf: 'D2' }), null)
    assert.equal(motifNomDossier('Plans Structure', dossiers, { dansPlans: true }), 'Un dossier porte déjà ce nom.')
  })

  test('document : nom proposé sans extension', () => {
    assert.equal(nomDocumentPropose('Fiche produit.PDF'), 'Fiche produit')
    assert.equal(nomDocumentPropose('archive.tar.gz'), 'archive.tar')
    assert.equal(nomDocumentPropose(''), 'Document')
  })
})

describe('fichiers', () => {
  test('genre et lecture dans l’app', () => {
    assert.equal(genreDocument({ type_mime: 'application/pdf', nom_fichier: 'a' }), 'pdf')
    assert.equal(genreDocument({ nom_fichier: 'photo.JPG' }), 'image')
    assert.equal(genreDocument({ type_mime: 'image/heic', nom_fichier: 'IMG.heic' }), 'autre')
    assert.equal(genreDocument({ nom_fichier: 'suivi.xlsx' }), 'tableur')
    assert.equal(genreDocument({ nom_fichier: 'note.docx' }), 'texte')
    assert.equal(genreDocument({ nom_fichier: 'plan.dwg' }), 'autre')
    assert.equal(lisibleDansApp({ nom_fichier: 'x.png' }), true)
    assert.equal(lisibleDansApp({ nom_fichier: 'x.docx' }), false)
  })

  test('refus : vide ou plus de 25 Mo', () => {
    assert.equal(refusFichier({ name: 'a.pdf', size: 0 }), 'a.pdf est vide.')
    assert.equal(refusFichier({ name: 'a.pdf', size: TAILLE_MAX_DOCUMENT + 1 }), 'a.pdf dépasse 25 Mo.')
    assert.equal(refusFichier({ name: 'a.pdf', size: 1000 }), null)
  })

  test('chemin : affaire en premier dossier, nom lisible, extension gardée', () => {
    assert.equal(cheminDocument('AFF', 'ID', 'Fiche Œuvre n°3 (été).PDF'), 'AFF/documents/ID-Fiche-OEuvre-n-3-ete.pdf')
    assert.equal(cheminDocument('AFF', 'ID', '...'), 'AFF/documents/ID-document')
  })

  test('copies sur l’appareil : à garder, puis périmées', () => {
    assert.deepEqual(cheminsDocumentsAGarder([{ chemin: 'a' }, { chemin: 'a' }, { chemin: null }]), ['a'])
    assert.deepEqual(copiesPerimees('AFF', ['AFF/documents/1', 'AFF/documents/2', 'AUTRE/documents/3'], ['AFF/documents/1']), ['AFF/documents/2'])
  })
})
