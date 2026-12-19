// ─── Export Excel du suivi financier du chantier ──────────────────────────────
//
// Reprend la mise en page du tableau que l'agence tenait à la main (pour
// l'envoyer au maître d'ouvrage) : identité de l'entreprise, financier,
// sous-traitant, travaux supplémentaires, situations de travaux, DGD. Les
// montants viennent de `buildTableau` et de `suiviSituations` : rien n'est
// recalculé ici. Testé (tests/financier-situations.test.js).

// Import par défaut (et non `* as`) : xlsx-js-style est un module CommonJS dont
// seul l'import par défaut expose `utils` sous Node (tests) comme sous Vite.
import XLSX from 'xlsx-js-style'
import { numeroLot } from '../../../shared/lots/numeroLot'
import { libelleGarantie, libelleTva, libelleSituation } from './situationsLogique'
import { ligneComptee, partsLigne, plusMoinsValues, cumulPlusMoins } from './tableauLogique'
import { CATEGORIES, CATEGORIES_FINANCIER, STATUTS, couleurSens } from './categoriesFinancier'
import { detailLigne } from './detailDevisLogique'

const EUROS = '#,##0.00 "€"'
const POURCENT = '0.00%'
const EUROS_SIGNES = '+#,##0.00 "€";-#,##0.00 "€";0.00 "€"'
const rgb = (hex) => hex.replace('#', '')
// Plus-value en rouge gras, moins-value en vert gras ; fond = catégorie
const styleMontant = (v, cat) => ({
  font: { bold: true, color: { rgb: rgb(couleurSens(v)) } },
  ...(cat ? { fill: rgb(CATEGORIES[cat].fond) } : {}),
})

// Les rangées d'un devis : une seule, ou une pour le devis (son total) puis
// une par poste. Sans détail, un devis qui ajoute et retire a ses deux parts.
function rangeesDevis(l) {
  const postes = detailLigne(l)
  const net = Number(l.montant_ht ?? 0)
  if (postes.length) {
    return [
      { l, objet: l.intitule ?? '', total: net },
      ...postes.map(p => ({ objet: `   – ${p.intitule}`, montant: p.montant_ht, cat: p.categorie })),
    ]
  }
  const { plus, moins } = partsLigne(l)
  if (plus && moins) {
    return [
      { l, objet: l.intitule ?? '', total: net, montant: plus, cat: l.categorie },
      { objet: '   – moins-value', montant: moins, cat: l.categorie },
    ]
  }
  return [{ l, objet: l.intitule ?? '', total: net, montant: net, cat: l.categorie }]
}

const bord = { style: 'thin', color: { rgb: 'BFB8B0' } }
const BORDURE = { top: bord, bottom: bord, left: bord, right: bord }
const style = (extra = {}) => ({
  font: { name: 'Arial', sz: 9, ...(extra.font ?? {}) },
  alignment: { vertical: 'center', wrapText: true, ...(extra.alignment ?? {}) },
  border: BORDURE,
  ...(extra.fill ? { fill: { fgColor: { rgb: extra.fill } } } : {}),
})

function dateFr(iso) {
  if (!iso) return ''
  const [a, m, j] = String(iso).slice(0, 10).split('-')
  return `${j}/${m}/${a}`
}

function texteDevis(l) {
  return [l.reference, l.date_devis ? `du ${dateFr(l.date_devis)}` : null].filter(Boolean).join(' ')
}

function texteSousTraitants(liste) {
  return (liste ?? []).map(st => [
    st.nom,
    st.montant_ht != null ? `${Number(st.montant_ht).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € sous-traités` : null,
    st.facture_cumule_ht != null ? `${Number(st.facture_cumule_ht).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € facturés` : null,
    st.prestations || null,
    st.paiement_direct ? 'paiement direct' : null,
  ].filter(Boolean).join(' · ')).join('\n')
}

/**
 * Le classeur (une feuille « Suivi financier »), sans l'écrire.
 * @param affaire  code_affaire, nom, moa_nom, adresse
 * @param tableau  résultat de buildTableau
 * @param suivi    résultat de suiviSituations (mêmes lots)
 */
export function classeurSuiviFinancier({ affaire = {}, tableau, suivi }) {
  const colonnes = suivi?.colonnes ?? []
  const nS = colonnes.length
  // Indices des colonnes
  const C = { num: 0, lot: 1, ent: 2, marche: 3, garantie: 4, st: 5, devis: 6, avenant: 7, statut: 8, objet: 9, cat: 10, montant: 11, totDevis: 12, comm: 13, totAv: 14, pctAv: 15, nouveau: 16 }
  const AVANCE = C.nouveau + 1
  const S0 = AVANCE + 1
  const CUMUL = S0 + nS
  const PCT = CUMUL + 1
  const DGD = PCT + 1
  const RECU = DGD + 1
  const TRANSMIS = DGD + 2
  const DERNIERE = TRANSMIS

  const ws = {}
  const merges = []
  const hauteurs = []
  let r = 0
  const ecrire = (c, valeur, s = {}, z) => {
    if (valeur === undefined) return
    const cell = { v: valeur ?? '', t: typeof valeur === 'number' ? 'n' : 's', s: style(s) }
    if (z && typeof valeur === 'number') cell.z = z
    ws[XLSX.utils.encode_cell({ c, r })] = cell
  }
  const bordures = (fond) => {
    for (let c = 0; c <= DERNIERE; c++) {
      const a = XLSX.utils.encode_cell({ c, r })
      if (!ws[a]) ws[a] = { v: '', t: 's', s: style(fond ? { fill: fond } : {}) }
    }
  }

  // Titre
  const titre = [
    [affaire.moa_nom, [affaire.code_affaire, affaire.nom].filter(Boolean).join(' - ')].filter(Boolean).join(' : '),
    affaire.adresse,
  ].filter(Boolean).join('\n')
  ecrire(0, titre || 'Suivi financier', { font: { bold: true, sz: 11 }, alignment: { wrapText: true } })
  merges.push({ s: { c: 0, r }, e: { c: C.garantie, r } })
  hauteurs[r] = { hpt: 42 }
  r++

  // Groupes
  const ENTETE = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: '2A8A4E', alignment: { horizontal: 'center' } }
  const groupes = [
    [0, C.ent, 'IDENTITÉ ENTREPRISE'],
    [C.marche, C.garantie, 'FINANCIER'],
    [C.st, C.st, 'SOUS-TRAITANT'],
    [C.devis, C.nouveau, 'TRAVAUX SUPPLÉMENTAIRES'],
    [AVANCE, PCT, 'SITUATIONS DE TRAVAUX'],
    [DGD, TRANSMIS, 'DGD'],
  ]
  for (const [d, f, libelle] of groupes) {
    ecrire(d, libelle, ENTETE)
    for (let c = d + 1; c <= f; c++) ecrire(c, '', ENTETE)
    if (f > d) merges.push({ s: { c: d, r }, e: { c: f, r } })
  }
  r++

  // En-têtes
  const SOUS = { font: { bold: true }, fill: 'EAF3EC', alignment: { horizontal: 'center' } }
  const entetes = [
    'N° LOT', 'LOT', 'ENTREPRISE', 'MONTANT HT', 'GARANTIE FINANCIÈRE',
    'Nom · montant sous-traité · montant facturé cumulé · prestations',
    'Devis (référence, date)', 'Avenant n°', 'Statut', 'Objet devis / avenant', 'Catégorie', 'Plus ou moins-value HT', 'Total devis HT', 'Commentaires',
    'Total HT cumul avenants', '% avenants', 'Nouveau montant HT marché de travaux',
    'Avance - Montant HT',
    ...colonnes.map(s => `${libelleSituation(s)}${s.date ? ` du ${dateFr(s.date)}` : ''} - Montant HT`),
    'Situations de travaux CUMUL Montant HT', '% avancement situations de travaux',
    'DGD Montant HT', 'Reçu le', 'Transmis le',
  ]
  entetes.forEach((t, c) => ecrire(c, t, SOUS))
  hauteurs[r] = { hpt: 48 }
  r++

  const suiviDe = new Map((suivi?.lignes ?? []).map(l => [l.lot_id, l]))
  const lotsReels = (tableau?.lots ?? []).filter(l => !l.sansLot)
  for (const lot of lotsReels) {
    const s = suiviDe.get(lot.id)
    const lignes = (lot.lignes ?? []).filter(ligneComptee)
    const debut = r
    const rangees = lignes.flatMap(rangeesDevis)
    const n = Math.max(1, rangees.length)
    for (let i = 0; i < n; i++) {
      const rangee = rangees[i]
      const l = rangee?.l
      if (i === 0) {
        ecrire(C.num, numeroLot(lot), { alignment: { horizontal: 'center' }, font: { bold: true } })
        ecrire(C.lot, lot.nom, { font: { bold: true } })
        ecrire(C.ent, lot.entreprise?.raison_sociale ?? '')
        ecrire(C.marche, lot.marche_base_ht || 0, {}, EUROS)
        ecrire(C.garantie, libelleGarantie(lot.garantie, lot.retenue_pct))
        ecrire(C.st, texteSousTraitants(lot.sous_traitants))
        ecrire(C.totAv, lot.total_supplements_ht, styleMontant(lot.total_supplements_ht), EUROS)
        ecrire(C.pctAv, lot.marche_base_ht > 0 ? lot.total_supplements_ht / lot.marche_base_ht : 0, {}, POURCENT)
        ecrire(C.nouveau, lot.total_lot_ht, { font: { bold: true } }, EUROS)
        ecrire(AVANCE, s?.avance_ht ?? 0, {}, EUROS)
        colonnes.forEach((sit, k) => ecrire(S0 + k, s?.montants[sit.id]?.montant_ht ?? 0, {}, EUROS))
        ecrire(CUMUL, s?.cumul_ht ?? 0, { font: { bold: true } }, EUROS)
        ecrire(PCT, s?.pct != null ? s.pct / 100 : 0, {}, POURCENT)
        ecrire(DGD, s?.dgd_ht ?? '', {}, EUROS)
        ecrire(RECU, dateFr(lot.dgd_recu_le))
        ecrire(TRANSMIS, dateFr(lot.dgd_transmis_le))
      }
      if (l) {
        ecrire(C.devis, texteDevis(l))
        ecrire(C.avenant, l.numero_avenant ?? '')
        const st = STATUTS[l.statut]
        if (st) ecrire(C.statut, st.label, { font: { bold: true, color: { rgb: rgb(st.color) } }, fill: rgb(st.bg), alignment: { horizontal: 'center' } })
        ecrire(C.totDevis, rangee.total, styleMontant(rangee.total), EUROS_SIGNES)
        ecrire(C.comm, l.commentaire ?? '')
      }
      if (rangee) {
        ecrire(C.objet, rangee.objet, l ? {} : { font: { color: { rgb: '5E5854' } } })
        if (rangee.montant !== undefined && CATEGORIES[rangee.cat]) {
          ecrire(C.cat, CATEGORIES[rangee.cat].label, { fill: rgb(CATEGORIES[rangee.cat].fond), alignment: { horizontal: 'center' } })
          ecrire(C.montant, rangee.montant, styleMontant(rangee.montant, rangee.cat), EUROS_SIGNES)
        }
      }
      bordures()
      r++
    }
    // Montants TTC au taux du lot
    const GRIS = { font: { color: { rgb: '5E5854' } }, fill: 'F7F5F2' }
    ecrire(C.lot, `Montants TTC (TVA ${libelleTva(lot.taux_tva)})`, GRIS)
    ecrire(C.marche, lot.marche_base_ttc, GRIS, EUROS)
    ecrire(C.totAv, lot.total_supplements_ht * lot.taux_tva, GRIS, EUROS)
    ecrire(C.nouveau, lot.total_lot_ttc, GRIS, EUROS)
    ecrire(AVANCE, (s?.avance_ht ?? 0) * lot.taux_tva, GRIS, EUROS)
    colonnes.forEach((sit, k) => ecrire(S0 + k, (s?.montants[sit.id]?.montant_ht ?? 0) * lot.taux_tva, GRIS, EUROS))
    ecrire(CUMUL, (s?.cumul_ht ?? 0) * lot.taux_tva, GRIS, EUROS)
    bordures('F7F5F2')
    r++
    // Retenue de garantie : attendue sur le marché, prélevée par situation
    const ORANGE = { font: { color: { rgb: '92400E' } }, fill: 'FFFBEB' }
    if (lot.garantie === 'retenue') {
      ecrire(C.lot, `Retenue de garantie ${String(lot.retenue_pct).replace('.', ',')} % (sur le TTC)`, ORANGE)
      ecrire(C.garantie, s?.retenue_attendue ?? 0, ORANGE, EUROS)
      if (s?.avance_ht) ecrire(AVANCE, 'sans retenue', ORANGE)
      colonnes.forEach((sit, k) => {
        const m = s?.montants[sit.id]
        ecrire(S0 + k, m?.sans_retenue && m?.montant_ht ? 'sans retenue' : (m?.retenue ?? 0), ORANGE, EUROS)
      })
      ecrire(CUMUL, s?.retenue_totale ?? 0, ORANGE, EUROS)
      ecrire(PCT, s?.retenue_attendue ? s.retenue_totale / s.retenue_attendue : 0, ORANGE, POURCENT)
    } else {
      ecrire(C.lot, libelleGarantie(lot.garantie), ORANGE)
    }
    bordures('FFFBEB')
    r++
    // Identité fusionnée sur les lignes des travaux supplémentaires
    if (n > 1) {
      for (const c of [C.num, C.lot, C.ent, C.marche, C.garantie, C.st, C.totAv, C.pctAv, C.nouveau, AVANCE, ...colonnes.map((_, k) => S0 + k), CUMUL, PCT, DGD, RECU, TRANSMIS]) {
        merges.push({ s: { c, r: debut }, e: { c, r: debut + n - 1 } })
      }
    }
    r++ // ligne vide entre deux lots
  }

  // Totaux
  const t = tableau?.totaux ?? {}
  const st = suivi?.totaux ?? {}
  const TOTAL = { font: { bold: true }, fill: 'EAF3EC' }
  ecrire(C.lot, 'TOTAL HORS TAXES', TOTAL)
  ecrire(C.marche, t.marches_base_ht ?? 0, TOTAL, EUROS)
  ecrire(C.garantie, st.retenue_attendue ?? 0, TOTAL, EUROS)
  ecrire(C.totAv, lotsReels.reduce((x, l) => x + l.total_supplements_ht, 0), TOTAL, EUROS)
  ecrire(C.pctAv, t.marches_base_ht > 0 ? lotsReels.reduce((x, l) => x + l.total_supplements_ht, 0) / t.marches_base_ht : 0, TOTAL, POURCENT)
  ecrire(C.nouveau, st.marche_ht ?? 0, TOTAL, EUROS)
  ecrire(AVANCE, st.avance_ht ?? 0, TOTAL, EUROS)
  colonnes.forEach((sit, k) => ecrire(S0 + k, st.par_situation?.[sit.id]?.montant_ht ?? 0, TOTAL, EUROS))
  ecrire(CUMUL, st.cumul_ht ?? 0, TOTAL, EUROS)
  ecrire(PCT, st.pct != null ? st.pct / 100 : 0, TOTAL, POURCENT)
  ecrire(DGD, st.dgd_ht ?? '', TOTAL, EUROS)
  bordures('EAF3EC')
  r += 2

  // Plus et moins-values par catégorie, sur tout le chantier : le récapitulatif
  // sert de légende aux couleurs
  {
    // Les seuls lots du classeur, comme ses totaux
    const pm = plusMoinsValues(lotsReels.flatMap(l => (l.lignes ?? []).filter(ligneComptee)))
    const titre = { font: { bold: true }, fill: 'EAF3EC' }
    ;[[C.objet, 'Travaux supplémentaires'], [C.cat, 'Catégorie'], [C.montant, 'Plus-values HT'], [C.totDevis, 'Moins-values HT']]
      .forEach(([c, v]) => ecrire(c, v, titre))
    r++
    for (const cat of CATEGORIES_FINANCIER) {
      const { plus, moins } = pm[cat]
      ecrire(C.cat, CATEGORIES[cat].label, { fill: rgb(CATEGORIES[cat].fond), alignment: { horizontal: 'center' } })
      ecrire(C.montant, plus, styleMontant(plus, cat), EUROS_SIGNES)
      ecrire(C.totDevis, moins, styleMontant(moins, cat), EUROS_SIGNES)
      r++
    }
    const cumul = cumulPlusMoins(pm)
    ecrire(C.cat, 'Toutes catégories', titre)
    ecrire(C.montant, cumul.plus, styleMontant(cumul.plus), EUROS_SIGNES)
    ecrire(C.totDevis, cumul.moins, styleMontant(cumul.moins), EUROS_SIGNES)
    r++
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: { c: DERNIERE, r: r - 1 } })
  ws['!merges'] = merges
  ws['!rows'] = hauteurs
  ws['!cols'] = [
    { wch: 6 }, { wch: 26 }, { wch: 22 }, { wch: 14 }, { wch: 18 }, { wch: 30 },
    { wch: 20 }, { wch: 9 }, { wch: 14 }, { wch: 34 }, { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 22 }, { wch: 14 }, { wch: 9 }, { wch: 16 },
    { wch: 14 },
    ...colonnes.map(() => ({ wch: 14 })),
    { wch: 16 }, { wch: 11 }, { wch: 14 }, { wch: 11 }, { wch: 11 },
  ]
  ws['!freeze'] = { xSplit: 3, ySplit: 3 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Suivi financier')
  return wb
}

/** Fabrique et télécharge le fichier. */
export function exporterSuiviFinancierExcel({ affaire, tableau, suivi }) {
  const wb = classeurSuiviFinancier({ affaire, tableau, suivi })
  const code = String(affaire?.code_affaire ?? 'affaire').replace(/[\\/:*?"<>|\s]+/g, '-')
  const date = new Date().toISOString().slice(0, 10)
  XLSX.writeFile(wb, `Suivi-financier_${code}_${date}.xlsx`)
}
