// Recherche du bandeau : catalogue des réglages, tri, droits, adresses
// (src/shared/recherche/). Le dernier bloc lit les sources : chaque code
// `ouvrir` du catalogue doit être traité par une page (`useOuvertureRecherche`).

import assert from 'node:assert/strict'
import { test, describe } from 'node:test'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { CATALOGUE } from '../src/shared/recherche/catalogue.js'
import {
  chercherEntrees, noteEntree, etatEntree, adresseEntree, porteeDeLAdresse, affaireDeLAdresse, sansDemande,
} from '../src/shared/recherche/rechercheLogique.js'
import { getAllModules } from '../src/modules/manifest.js'

const AGENCE = {
  portee: 'affaire', estAgence: true, periode: 'chantier', canEdit: true, peutModifierFiche: true,
  acces: { gestion: false, facturation: false, outils: true, admin: false },
}
const titres = (r) => r.map((x) => x.entree.titre)

describe('chercher un réglage', () => {
  test('« TVA » propose la TVA de l’affaire et celle d’un lot, en tête', () => {
    const r = titres(chercherEntrees(CATALOGUE, 'TVA', AGENCE))
    assert.deepEqual(r.slice(0, 2).sort(), ['TVA de l’affaire', 'TVA d’un lot'].sort())
  })

  test('sans majuscules ni accents, synonymes compris', () => {
    assert.ok(titres(chercherEntrees(CATALOGUE, 'conges', AGENCE)).includes('Périodes bloquées et congés'))
    assert.ok(titres(chercherEntrees(CATALOGUE, 'ECHEANCE', AGENCE)).includes('Échéances du planning chantier'))
    assert.ok(titres(chercherEntrees(CATALOGUE, 'parcelle', AGENCE)).includes('Références cadastrales'))
    assert.ok(titres(chercherEntrees(CATALOGUE, 'prefecture', AGENCE)).includes('Marge admissible des plus-values'))
  })

  test('tous les mots tapés doivent se trouver', () => {
    const r = titres(chercherEntrees(CATALOGUE, 'export planning', AGENCE))
    assert.ok(r.includes('Exporter le planning chantier en PDF'))
    assert.ok(!r.includes('Exporter le suivi financier en PDF'))
  })

  test('à note égale, la période en cours passe devant', () => {
    const chantier = titres(chercherEntrees(CATALOGUE, 'périodes', AGENCE))
    assert.equal(chantier[0], 'Périodes bloquées et congés')
    assert.equal(chercherEntrees(CATALOGUE, 'périodes', AGENCE)[0].entree.module, 'planning-chantier')
    const etude = chercherEntrees(CATALOGUE, 'périodes', { ...AGENCE, periode: 'etude' })
    assert.equal(etude[0].entree.module, 'planning-etude')
  })

  test('le titre l’emporte sur les mots-clés', () => {
    const tva = CATALOGUE.find((e) => e.titre === 'TVA de l’affaire')
    const situations = CATALOGUE.find((e) => e.titre === 'Situations de travaux')
    assert.equal(noteEntree(tva, 'tva'), 0)
    assert.ok(noteEntree(situations, 'factures') > noteEntree(tva, 'tva'))
  })

  test('saisie vide ou sans réponse : rien', () => {
    assert.deepEqual(chercherEntrees(CATALOGUE, '   ', AGENCE), [])
    assert.deepEqual(chercherEntrees(CATALOGUE, 'zzzzqx', AGENCE), [])
  })
})

describe('portail et droits', () => {
  test('au portail, aucun réglage d’affaire', () => {
    const portail = { ...AGENCE, portee: 'portail', periode: null }
    assert.deepEqual(chercherEntrees(CATALOGUE, 'TVA', portail), [])
    assert.deepEqual(titres(chercherEntrees(CATALOGUE, 'nouvelle', portail)), ['Nouvelle affaire'])
  })

  test('pages du portail selon les accès', () => {
    const portail = { ...AGENCE, portee: 'portail' }
    assert.equal(chercherEntrees(CATALOGUE, 'gestion d’agence', portail).length, 0)
    const associe = { ...portail, acces: { ...portail.acces, gestion: true } }
    assert.deepEqual(titres(chercherEntrees(CATALOGUE, 'gestion d’agence', associe)), ['Gestion d’agence'])
  })

  test('lecture seule : l’entrée reste, grisée, avec la raison', () => {
    const lecture = { ...AGENCE, canEdit: false, peutModifierFiche: false }
    const [tva] = chercherEntrees(CATALOGUE, 'TVA de l’affaire', lecture)
    assert.equal(tva.permise, false)
    assert.match(tva.raison, /Lecture seule/)
    // Consulter reste permis
    const [exp] = chercherEntrees(CATALOGUE, 'exporter le suivi financier', lecture)
    assert.equal(exp.permise, true)
  })

  test('collaborateur sans la fiche : la TVA de l’affaire est au responsable', () => {
    const etat = etatEntree(CATALOGUE.find((e) => e.titre === 'TVA de l’affaire'), { ...AGENCE, peutModifierFiche: false })
    assert.deepEqual(etat, { permise: false, raison: 'Réservé au responsable de l’affaire' })
    const lot = etatEntree(CATALOGUE.find((e) => e.titre === 'TVA d’un lot'), { ...AGENCE, peutModifierFiche: false })
    assert.equal(lot.permise, true)
  })

  test('un intervenant extérieur ne voit que les visites', () => {
    const ext = { ...AGENCE, estAgence: false }
    assert.deepEqual(chercherEntrees(CATALOGUE, 'TVA', ext), [])
    const r = chercherEntrees(CATALOGUE, 'présences', ext)
    assert.ok(r.length > 0 && r.every((x) => x.entree.module === 'comptes-rendus'))
  })
})

describe('adresses', () => {
  test('fiche de l’affaire : vue d’ensemble, fenêtre et champ', () => {
    const tva = CATALOGUE.find((e) => e.titre === 'TVA de l’affaire')
    assert.equal(adresseEntree(tva, 'A1'), '/affaires/A1?ouvrir=fiche&champ=tva')
  })

  test('module, paramètres propres puis fenêtre', () => {
    const situation = CATALOGUE.find((e) => e.titre === 'Ajouter une situation de travaux')
    assert.equal(adresseEntree(situation, 'A1'), '/affaires/A1/financier-chantier?onglet=situations&ouvrir=situation')
    const guide = CATALOGUE.find((e) => e.titre === 'Guide de rédaction de l’IA')
    assert.equal(adresseEntree(guide, 'A1'), '/affaires/A1/comptes-rendus?vue=enregistrements&ensuite=guide-ia&ouvrir=visite')
  })

  test('portail et pages hors affaire', () => {
    assert.equal(adresseEntree(CATALOGUE.find((e) => e.titre === 'Nouvelle affaire')), '/dashboard?ouvrir=nouvelle-affaire')
    assert.equal(adresseEntree(CATALOGUE.find((e) => e.titre === 'Carnet d’adresses')), '/carnet-adresses')
  })

  test('où la barre apparaît', () => {
    assert.equal(porteeDeLAdresse('/dashboard'), 'portail')
    assert.equal(porteeDeLAdresse('/affaires/A1'), 'affaire')
    assert.equal(porteeDeLAdresse('/affaires/A1/planning-chantier'), 'affaire')
    assert.equal(porteeDeLAdresse('/home'), null)
    assert.equal(porteeDeLAdresse('/carnet-adresses'), null)
    assert.equal(affaireDeLAdresse('/affaires/A1/todo'), 'A1')
    assert.equal(affaireDeLAdresse('/dashboard'), null)
  })

  test('une demande traitée ne reste pas dans l’adresse', () => {
    const p = sansDemande(new URLSearchParams('onglet=situations&ouvrir=situation&champ=x'))
    assert.equal(p.toString(), 'onglet=situations')
  })
})

describe('catalogue', () => {
  const modules = new Set(getAllModules().map((m) => m.path))

  test('chaque module visé existe au manifeste', () => {
    for (const e of CATALOGUE) if (e.module) assert.ok(modules.has(e.module), `${e.titre} : module ${e.module} inconnu`)
  })

  test('titres + lieux uniques, champs remplis', () => {
    const vus = new Set()
    for (const e of CATALOGUE) {
      const cle = `${e.titre}|${e.lieu}`
      assert.ok(!vus.has(cle), `en double : ${cle}`)
      vus.add(cle)
      assert.ok(e.titre && e.lieu, `entrée incomplète : ${JSON.stringify(e)}`)
      assert.ok(e.ouvrir || e.params || e.module || e.chemin, `${e.titre} ne mène nulle part`)
    }
  })

  // Lit toutes les sources : un code `ouvrir` sans page qui le traite serait
  // un résultat qui ne fait rien
  test('chaque fenêtre demandée est traitée par une page', () => {
    const fichiers = []
    const parcourir = (dossier) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = join(dossier, nom)
        if (statSync(chemin).isDirectory()) parcourir(chemin)
        else if (/\.(jsx?|tsx?)$/.test(nom)) fichiers.push(readFileSync(chemin, 'utf-8'))
      }
    }
    parcourir(new URL('../src', import.meta.url).pathname)
    const avecGestionnaires = fichiers.filter((t) => t.includes('useOuvertureRecherche(') && !t.includes('export function useOuvertureRecherche'))
    const codes = new Set(CATALOGUE.flatMap((e) => [e.ouvrir, e.params?.ensuite]).filter(Boolean))
    codes.add('vue-cr') // posé par la liste des visites, traité par CrDetail
    for (const code of codes) {
      const motif = new RegExp(`['"]${code}['"]\\s*:`)
      assert.ok(avecGestionnaires.some((t) => motif.test(t)), `aucune page ne traite « ouvrir=${code} »`)
    }
  })
})
