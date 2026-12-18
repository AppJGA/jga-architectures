// Facturation : échéances cochées « à facturer », leur état, ce qu'il faut
// notifier chaque matin, et la ligne de suivi écrite par l'administration.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  datePrevue, aujourdhuiParis, echeancesFacturation, etatEcheance, listesFacturation, compteAFacturer,
  aNotifier, notificationsAEnvoyer, accesFacturationProfil, lireMontant, ligneSuivi, cleEcheance,
} from '../src/facturation/facturationLogique.js'

const affaires = [
  { id: 'a1', code_affaire: '2618-LVV', nom: 'Les Vignes' },
  { id: 'a2', code_affaire: '2606-CPA', nom: 'CPA' },
]

test('jour prévu : la date au chantier, le vendredi de la semaine à l’étude', () => {
  assert.equal(datePrevue({ date: '2026-12-10' }, 'chantier'), '2026-12-10')
  assert.equal(datePrevue({ semaine: 51, annee: 2026 }, 'etude'), '2026-12-18')
  assert.equal(datePrevue({ semaine: '51', annee: '2026' }, 'etude'), '2026-12-18')
  assert.equal(datePrevue({}, 'etude'), null)
})

test('aujourd’hui à Paris, même quand l’heure UTC est encore la veille', () => {
  assert.equal(aujourdhuiParis(new Date('2026-12-17T23:30:00Z')), '2026-12-18')
  assert.equal(aujourdhuiParis(new Date('2026-07-01T22:30:00Z')), '2026-07-02') // heure d’été
  assert.equal(aujourdhuiParis(new Date('2026-12-17T06:00:00Z')), '2026-12-17')
})

test('seules les échéances cochées entrent, avec leur affaire', () => {
  const ev = echeancesFacturation({
    jalonsChantier: [
      { id: 1, affaire_id: 'a2', label: 'Réception', date: '2026-12-15', a_facturer: true, couleur: '#000' },
      { id: 2, affaire_id: 'a2', label: 'Hors d’eau', date: '2026-12-01', a_facturer: false },
      { id: 3, affaire_id: 'inconnue', label: 'Réception', date: '2026-12-01', a_facturer: true },
    ],
    jalonsEtude: [{ id: 1, affaire_id: 'a1', label: 'Rendu APD', semaine: 51, annee: 2026, a_facturer: true }],
    affaires,
  })
  assert.deepEqual(ev.map((e) => e.cle), ['chantier-1', 'etude-1'])
  assert.equal(ev[1].date, '2026-12-18')
  assert.equal(ev[1].semaine, 51)
  assert.equal(ev[0].affaire.code_affaire, '2606-CPA')
})

test('une échéance traitée puis retirée du planning reste dans l’historique', () => {
  const ev = echeancesFacturation({
    jalonsChantier: [{ id: 1, affaire_id: 'a2', label: 'Réception', date: '2026-12-15', a_facturer: false }],
    affaires,
    suivis: [
      { origine: 'chantier', jalon_id: 1, affaire_id: 'a2', copie_libelle: 'Réception', copie_date: '2026-12-14', statut: 'facturee' },
      { origine: 'etude', jalon_id: 99, affaire_id: 'a1', copie_libelle: 'Rendu ESQ', copie_date: '2026-06-05', statut: 'non_facturee' },
    ],
  })
  assert.deepEqual(ev.map((e) => [e.cle, e.horsPlanning, e.date]), [['etude-99', true, '2026-06-05'], ['chantier-1', true, '2026-12-14']])
})

test('état : à venir, à facturer le jour même, puis traitée', () => {
  const base = { date: '2026-12-17', suivi: null }
  assert.equal(etatEcheance(base, '2026-12-16'), 'a-venir')
  assert.equal(etatEcheance(base, '2026-12-17'), 'a-facturer')
  assert.equal(etatEcheance(base, '2027-01-10'), 'a-facturer')
  assert.equal(etatEcheance({ ...base, suivi: { statut: 'facturee' } }, '2027-01-10'), 'facturee')
  assert.equal(etatEcheance({ ...base, suivi: { statut: 'non_facturee' } }, '2027-01-10'), 'non-facturee')
})

test('listes et compteur de la cloche', () => {
  const ev = [
    { cle: 'a', date: '2026-12-01', suivi: null },
    { cle: 'b', date: '2026-12-10', suivi: { statut: 'facturee' } },
    { cle: 'c', date: '2026-12-12', suivi: null },
    { cle: 'd', date: '2026-12-30', suivi: null },
    { cle: 'e', date: '2026-11-01', suivi: { statut: 'non_facturee' } },
  ]
  const l = listesFacturation(ev, '2026-12-17')
  assert.deepEqual(l.aFacturer.map((e) => e.cle), ['a', 'c'])
  assert.deepEqual(l.aVenir.map((e) => e.cle), ['d'])
  assert.deepEqual(l.traitees.map((e) => e.cle), ['b', 'e'])
  assert.equal(compteAFacturer(ev, '2026-12-17'), 2)
})

test('à notifier : le jour même et les 7 jours passés, jamais deux fois au même jour prévu', () => {
  const affaire = affaires[0]
  const ev = (cle, date, suivi = null) => ({ cle, origine: cle.split('-')[0], jalonId: +cle.split('-')[1], date, suivi, affaire, horsPlanning: false })
  const echeances = [
    ev('chantier-1', '2026-12-17'),
    ev('chantier-2', '2026-12-10'),
    ev('chantier-3', '2026-12-09'), // 8 jours : trop ancienne
    ev('chantier-4', '2026-12-18'), // demain
    ev('chantier-5', '2026-12-16', { statut: 'facturee' }),
    ev('etude-6', '2026-12-15'),
    { ...ev('etude-7', '2026-12-16'), horsPlanning: true },
  ]
  const notifiees = [
    { origine: 'etude', jalon_id: 6, date_prevue: '2026-12-15' },
    { origine: 'chantier', jalon_id: 2, date_prevue: '2026-12-03' }, // ancienne date : déplacée depuis
  ]
  assert.deepEqual(aNotifier(echeances, notifiees, '2026-12-17').map((e) => e.cle), ['chantier-1', 'chantier-2'])
})

test('notifications : une par échéance, une seule au-delà de trois', () => {
  const ev = (n) => ({ cle: cleEcheance('chantier', n), libelle: `Réception ${n}`, affaire: affaires[1] })
  const trois = notificationsAEnvoyer([ev(1), ev(2), ev(3)])
  assert.equal(trois.length, 3)
  assert.equal(trois[0].corps, '2606-CPA – CPA : Réception 1')
  assert.equal(trois[0].url, '/facturation?echeance=chantier-1')
  assert.notEqual(trois[0].tag, trois[1].tag)
  const quatre = notificationsAEnvoyer([ev(1), ev(2), ev(3), ev(4)])
  assert.equal(quatre.length, 1)
  assert.equal(quatre[0].titre, '4 facturations à lancer')
  assert.equal(quatre[0].url, '/facturation')
  assert.deepEqual(notificationsAEnvoyer([]), [])
})

test('notifications : une étiquette par jour, sinon macOS remplace la précédente sans bannière', () => {
  const ev = (n) => ({ cle: cleEcheance('chantier', n), libelle: `Réception ${n}`, affaire: affaires[1] })
  const quatre = [ev(1), ev(2), ev(3), ev(4)]
  assert.notEqual(notificationsAEnvoyer(quatre, '2026-12-17')[0].tag, notificationsAEnvoyer(quatre, '2026-12-18')[0].tag)
  assert.notEqual(notificationsAEnvoyer([ev(1)], '2026-12-17')[0].tag, notificationsAEnvoyer([ev(1)], '2026-12-18')[0].tag)
})

test('qui reçoit les notifications', () => {
  assert.equal(accesFacturationProfil({ type_compte: 'agence', est_administratif: true }), true)
  assert.equal(accesFacturationProfil({ type_compte: 'agence', est_associe: true }), true)
  assert.equal(accesFacturationProfil({ type_compte: 'agence', est_admin: true }), true)
  assert.equal(accesFacturationProfil({ type_compte: 'agence' }), false)
  assert.equal(accesFacturationProfil({ type_compte: 'exterieur', est_administratif: true }), false)
  assert.equal(accesFacturationProfil(null), false)
})

test('montant saisi', () => {
  assert.equal(lireMontant('12 500,50'), 12500.5)
  assert.equal(lireMontant('1234.5 €'), 1234.5)
  assert.equal(lireMontant('12 000'), 12000)
  assert.equal(lireMontant(''), null)
  assert.ok(Number.isNaN(lireMontant('douze')))
  assert.ok(Number.isNaN(lireMontant('12,345')))
})

test('ligne de suivi : facturée, ou ne pas facturer sans montant', () => {
  const ev = { affaire: affaires[0], origine: 'etude', jalonId: 4, libelle: 'Rendu APD', date: '2026-12-18' }
  const { ligne } = ligneSuivi(ev, { statut: 'facturee', factureLe: '2026-12-19', numero: ' F-2026-112 ', montant: '8 400', note: '' })
  assert.deepEqual(ligne, {
    affaire_id: 'a1', origine: 'etude', jalon_id: 4, copie_libelle: 'Rendu APD', copie_date: '2026-12-18',
    statut: 'facturee', facture_le: '2026-12-19', numero_facture: 'F-2026-112', montant_ht: 8400, note: null,
  })
  const non = ligneSuivi(ev, { statut: 'non_facturee', factureLe: '2026-12-19', numero: 'X', montant: '10', note: 'Compris dans l’APS' }).ligne
  assert.equal(non.montant_ht, null)
  assert.equal(non.numero_facture, null)
  assert.equal(non.facture_le, null)
  assert.equal(non.note, 'Compris dans l’APS')
  assert.match(ligneSuivi(ev, { statut: 'facturee', montant: 'abc' }).erreur, /Montant/)
  assert.match(ligneSuivi(ev, { statut: '' }).erreur, /Facturée/)
})
