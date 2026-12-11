// PDF du devis d'une ligne du suivi financier (migration 088)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  nomFichierPropre, cheminDevis, refusDevis, erreurSans088, TAILLE_MAX_DEVIS,
} from '../src/modules/chantier/financier/devisLogique.js'

test('nomFichierPropre : sans accents ni espaces, toujours en .pdf', () => {
  assert.equal(nomFichierPropre('Devis n°12 – Façade (v2).PDF'), 'Devis-n-12-Facade-v2.pdf')
  assert.equal(nomFichierPropre('Œuvre & cœur.pdf'), 'OEuvre-coeur.pdf')
  assert.equal(nomFichierPropre(''), 'devis.pdf')
  assert.equal(nomFichierPropre('---.pdf'), 'devis.pdf')
  assert.ok(nomFichierPropre('a'.repeat(200) + '.pdf').length <= 84)
})

test('cheminDevis : l’affaire en premier dossier, puis la ligne', () => {
  assert.equal(
    cheminDevis('aff-1', 'lig-2', 'Devis façade.pdf', 1700000000000),
    'aff-1/devis/lig-2/1700000000000-Devis-facade.pdf',
  )
})

test('refusDevis : PDF seulement, ni vide ni trop lourd', () => {
  assert.equal(refusDevis({ name: 'devis.pdf', type: 'application/pdf', size: 1000 }), null)
  // Type absent (certains navigateurs) : l'extension suffit
  assert.equal(refusDevis({ name: 'DEVIS.PDF', type: '', size: 1000 }), null)
  assert.match(refusDevis({ name: 'photo.jpg', type: 'image/jpeg', size: 1000 }), /PDF/)
  assert.match(refusDevis({ name: 'gros.pdf', type: 'application/pdf', size: TAILLE_MAX_DEVIS + 1 }), /25 Mo/)
  assert.match(refusDevis({ name: 'vide.pdf', type: 'application/pdf', size: 0 }), /vide/)
  assert.match(refusDevis(null), /Aucun/)
})

test('erreurSans088 : colonne ou stockage absents', () => {
  assert.equal(erreurSans088({ code: 'PGRST204', message: "Could not find the 'devis_chemin' column" }), true)
  assert.equal(erreurSans088({ code: '42703', message: 'column "devis_nom" does not exist' }), true)
  assert.equal(erreurSans088({ message: 'Bucket not found' }), true)
  assert.equal(erreurSans088({ code: '42703', message: 'column "autre" does not exist' }), false)
  assert.equal(erreurSans088({ message: 'new row violates row-level security policy' }), false)
  assert.equal(erreurSans088(null), false)
})
