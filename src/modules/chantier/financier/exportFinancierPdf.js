// ─── Export PDF du suivi financier du chantier ──────────────────────────────
//
// Une page HTML imprimée par le navigateur, comme les plannings : la même
// page sert à l'aperçu de la fenêtre d'export (`apercu`) et à l'impression.
// On y met les onglets cochés — marchés et travaux supplémentaires,
// situations, fin de chantier — soit tous sur une seule feuille, soit chacun
// sur la sienne. **Un tableau n'est jamais coupé** (demande de l'agence) :
// chaque feuille est réduite à l'échelle jusqu'à tenir entière dans le
// format choisi (`SCRIPT`, recherche de la plus grande réduction qui tienne).
//
// Les montants viennent de `buildTableau` et de `suiviSituations` : rien
// n'est recalculé ici. Pur, sans navigateur (tests/financier-pdf.test.js).

import { echapperHtml } from '../../../shared/echapperHtml'
import { formatEurosCentimes } from '../../../shared/montants'
import { margeAdmissible, depasseMarge, lotDepasseMarge, libelleMarge, MENTION_PREFECTURE } from './margeLogique'
import { numeroLot, libelleNumeroLot } from '../../../shared/lots/numeroLot'
import { nettoyerHtml, estVide } from '../../../shared/planning/export/texteRiche'
import { MARGE_PAGE_MM, STYLE_APERCU } from '../../../shared/planning/export/miseEnPageExport'
import { libelleGarantie, libelleTva, libelleSituation, formatPourcent } from './situationsLogique'
import { ligneComptee, partsLigne, CATEGORIES_FINANCIER, colonnesTravaux, valeurCase, lireRegroupement, cumulPlusMoins, pourcentsPlusMoins } from './tableauLogique'

export const ONGLETS_PDF = [
  { id: 'marches', libelle: 'Marchés et travaux supplémentaires' },
  { id: 'situations', libelle: 'Situations de travaux' },
  { id: 'fin', libelle: 'Fin de chantier (DGD et retenue)' },
]

/** Informations affichées, cochées par défaut sauf mention. */
export const OPTIONS_PDF = [
  { id: 'chiffresCles', libelle: 'Chiffres clés en tête', aide: 'Marchés, aléas, adaptations, demandes du maître d’ouvrage, total' },
  { id: 'ttc', libelle: 'Montants TTC', aide: 'Sous chaque montant HT, au taux du lot' },
  { id: 'detailLignes', libelle: 'Détail des travaux supplémentaires', aide: 'Sinon, une ligne par lot' },
  { id: 'refuses', libelle: 'Travaux refusés ou non comptés', aide: 'Refusés barrés, non comptés en gris ; hors des totaux' },
  { id: 'references', libelle: 'Devis, avenants et commentaires' },
  { id: 'sousTraitants', libelle: 'Sous-traitants' },
  { id: 'avancement', libelle: 'Avancement du planning', aide: 'À côté du % facturé, dans les situations' },
  { id: 'retenue', libelle: 'Retenue de garantie', aide: 'Par situation et retenue à libérer' },
  { id: 'prefecture', libelle: 'Mention « commission de préfecture »', aide: 'Sous chaque lot dont les plus-values dépassent la marge admissible' },
]

export const OPTIONS_DEFAUT = Object.fromEntries(OPTIONS_PDF.map(o => [o.id, true]))

const CATEGORIES = { aleas: 'Aléa chantier', adaptation_moe: 'Adapt./Err. MOE', demande_mo: 'Demande MO' }
const ENTETES_CAT = { aleas: 'Aléas', adaptation_moe: 'Adapt. MOE', demande_mo: 'Dem. MO' }
const STATUTS = { avenant_signe: 'Avenant signé', devis_valide: 'Devis validé', en_attente: 'En attente', refuse: 'Refusé' }
const VERT = '#2A8A4E'

// Symbole de la préfecture (dessin de lucide « landmark »), le même qu'à l'écran
const SYMBOLE_PREFECTURE = '<svg class="pref" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 18v-7"/><path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/></svg>'

const signePct = (v) => `${v > 0 ? '+' : ''}${e(formatPourcent(v))}`

/** Le % d'un lot ou du chantier : orange et symbole au-delà de la marge. */
function pourcentMarge(v, marge) {
  if (!v) return '—'
  return depasseMarge(v, marge) ? `<span class="depasse">${SYMBOLE_PREFECTURE}${signePct(v)}</span>` : signePct(v)
}

const e = echapperHtml
const euro = (v) => (v === null || v === undefined || v === 0 ? '—' : e(formatEurosCentimes(v) ?? '—'))
const euroSigne = (v) => (v ? `${v > 0 ? '+' : ''}${e(formatEurosCentimes(v))}` : '—')

function dateFr(iso) {
  if (!iso) return ''
  const [a, m, j] = String(iso).slice(0, 10).split('-')
  return j && m && a ? `${j}/${m}/${a}` : ''
}

/** Petit TTC sous un montant HT, si demandé. */
function sousTtc(ht, taux, options) {
  if (!options.ttc || !ht) return ''
  return `<span class="ttc">${e(formatEurosCentimes(ht * taux))} TTC</span>`
}

/** Les onglets à imprimer, dans l'ordre de l'écran. */
export function ongletsRetenus(onglets, { situationsDisponibles = true } = {}) {
  return ONGLETS_PDF
    .map(o => o.id)
    .filter(id => onglets?.[id] && (id === 'marches' || situationsDisponibles))
}

// ─── Chiffres clés ───────────────────────────────────────────────────────────

function chiffresCles(totaux, affaire) {
  const seuil = affaire?.seuil_aleas_pct ?? 5
  const alerte = (totaux.alea_budget_pct ?? 0) > seuil && totaux.marches_base_ht > 0
  const carte = (libelle, valeur, sous = '', classe = '') =>
    `<div class="carte ${classe}"><div class="carte-libelle">${libelle}</div><div class="carte-valeur">${valeur}</div>${sous ? `<div class="carte-sous">${sous}</div>` : ''}</div>`
  return `<div class="cartes">
    ${carte('Marchés de base', `${euro(totaux.marches_base_ht)} HT`)}
    ${carte('Aléas chantier', totaux.total_aleas_ht ? `${euroSigne(totaux.total_aleas_ht)} HT` : '—',
      totaux.marches_base_ht > 0 ? `${e(formatPourcent(totaux.alea_budget_pct))} / ${e(String(seuil))} % contractuels` : '', alerte ? 'alerte' : '')}
    ${carte('Adapt. / Err. MOE', totaux.total_adaptation_ht ? `${euroSigne(totaux.total_adaptation_ht)} HT` : '—')}
    ${carte('Demandes MO', totaux.total_mo_ht ? `${euroSigne(totaux.total_mo_ht)} HT` : '—')}
    ${carte('Total chantier', `${euro(totaux.total_general_ht)} HT`,
      [`${euro(totaux.total_general_ttc)} TTC`, totaux.marches_base_ht > 0 ? pourcentMarge(totaux.delta_pct, margeAdmissible(affaire)) : ''].filter(Boolean).join(' · '))}
  </div>`
}

// ─── Marchés et travaux supplémentaires ──────────────────────────────────────

function referenceLigne(l, options) {
  if (!options.references) return ''
  const morceaux = [
    l.ftm_numero != null ? `FTM-${String(l.ftm_numero).padStart(3, '0')}` : null,
    l.numero_avenant ? `Av. n°${l.numero_avenant}` : null,
    l.reference || l.date_devis ? ['Devis', l.reference, l.date_devis ? `du ${dateFr(l.date_devis)}` : null].filter(Boolean).join(' ') : null,
  ].filter(Boolean)
  const ref = morceaux.length ? `<span class="ref">${e(morceaux.join(' · '))}</span>` : ''
  const comm = l.commentaire ? `<div class="commentaire">${e(l.commentaire)}</div>` : ''
  return ref + comm
}

function sousTraitantsHtml(lot, nbCol) {
  return (lot.sous_traitants ?? []).map(st => {
    const details = [
      st.montant_ht != null ? `${formatEurosCentimes(st.montant_ht) ?? '0,00 €'} sous-traités` : null,
      st.facture_cumule_ht != null ? `${formatEurosCentimes(st.facture_cumule_ht) ?? '0,00 €'} facturés` : null,
      st.prestations || null,
      st.paiement_direct ? 'paiement direct' : null,
    ].filter(Boolean)
    return `<tr class="st"><td colspan="2">Sous-traitant : <b>${e(st.nom)}</b>${details.length ? ` · ${e(details.join(' · '))}` : ''}</td><td colspan="${nbCol - 2}"></td></tr>`
  }).join('')
}

// Les cases des travaux supplémentaires, comme à l'écran : plus-values puis
// moins-values de chaque catégorie, ou le net d'une catégorie regroupée.
// Sans `pm`, des tirets.
function casesPlusMoins(colonnes, pm, muet = false) {
  return colonnes.map(({ cat, sens }) => {
    const v = valeurCase(pm, cat, sens)
    return `<td class="m${sens !== 'moins' ? ' pm-debut' : ''}${muet || !v ? ' muet' : ''}">${v ? euroSigne(v) : (muet ? '—' : '')}</td>`
  }).join('')
}

// Travaux supplémentaires toutes catégories, sous le total : plus-values et
// moins-values séparées, ou leur net, comme à l'écran
function ligneCumul(totaux, regroupees, nbColonnesTravaux, nbApres) {
  const cumul = cumulPlusMoins(totaux.plus_moins)
  const pcts = pourcentsPlusMoins(totaux.plus_moins, totaux.marches_base_ht)
  const enPct = (v) => (totaux.marches_base_ht > 0 && v ? ` <span class="pct-cumul">(${signePct(v)})</span>` : '')
  const montant = (libelle, v, p, classe) => `<span class="cumul-bloc"><span class="cumul-libelle">${libelle}</span> <span class="${v ? classe : 'muet'}">${euroSigne(v)}</span>${enPct(p)}</span>`
  const contenu = regroupees.cumul
    ? montant('Net', cumul.net, pcts.net, cumul.net < 0 ? 'mv' : 'pv')
    : montant('Plus-values', cumul.plus, pcts.plus, 'pv') + montant('Moins-values', cumul.moins, pcts.moins, 'mv')
  return `<tr class="cumul"><td colspan="2">Travaux supplémentaires, toutes catégories</td><td colspan="${nbColonnesTravaux}" class="m">${contenu}</td>${'<td></td>'.repeat(nbApres)}</tr>`
}

function blocMarches(tableau, affaire, options, regroupees) {
  const { lots, totaux } = tableau
  const colonnes = colonnesTravaux(regroupees)
  // Le % : une colonne (net) ou deux (plus-values, moins-values), comme à l'écran
  const pctSepare = !regroupees.pct
  const nbPct = pctSepare ? 2 : 1
  const nbCol = 4 + colonnes.length + nbPct + (options.ttc ? 1 : 0)
  const marge = margeAdmissible(affaire)
  const pctVides = '<td></td>'.repeat(nbPct)
  const casesPct = (pm, marche) => {
    const p = pourcentsPlusMoins(pm, marche)
    if (!pctSepare) return `<td class="m">${marche > 0 ? pourcentMarge(p.net, marge) : '—'}</td>`
    return `<td class="m pv">${p.plus ? signePct(p.plus) : ''}</td><td class="m mv">${p.moins ? signePct(p.moins) : ''}</td>`
  }
  const lignesLot = (lot) => {
    const lignes = options.detailLignes
      ? lot.lignes.filter(l => options.refuses || ligneComptee(l))
      : []
    const nom = lot.sansLot ? e(lot.nom) : e(libelleNumeroLot(lot))
    // Une ligne décochée (devis non retenu) reste lisible, en gris, sans être barrée
    const classeLigne = (l) => (l.statut === 'refuse' ? ' refuse' : !ligneComptee(l) ? ' non-comptee' : '')
    const detail = lignes.map(l => `<tr class="ligne${classeLigne(l)}">
      <td class="des">${e(l.intitule ?? '')} <span class="statut s-${e(l.statut)}">${e(STATUTS[l.statut] ?? '')}</span> <span class="cat">${e(CATEGORIES[l.categorie] ?? '')}</span>${l.statut !== 'refuse' && !ligneComptee(l) ? ' <span class="cat">non compté</span>' : ''}${referenceLigne(l, options)}</td>
      <td></td>
      ${casesPlusMoins(colonnes, { [l.categorie]: partsLigne(l) })}
      <td></td>${pctVides}${options.ttc ? '<td></td>' : ''}
    </tr>`).join('')

    const base = lot.marche_base_ht
      ? `<tr class="base">
        <td class="des"><b>${nom}</b></td>
        <td>${e(lot.entreprise?.raison_sociale ?? '—')}</td>
        ${casesPlusMoins(colonnes, null, true)}
        <td class="m"><b>${euro(lot.marche_base_ht)}</b></td>
        <td class="m muet" colspan="${nbPct}">base</td>
        ${options.ttc ? `<td class="m muet">${euro(lot.marche_base_ttc)}${lot.taux_tva_propre != null ? `<span class="ttc">TVA ${e(libelleTva(lot.taux_tva))}</span>` : ''}</td>` : ''}
      </tr>`
      : `<tr class="base vide"><td class="des" colspan="${nbCol}"><i>${nom}</i> — ${lot.sansLot ? 'à rattacher à un lot' : 'marché non renseigné'}</td></tr>`

    // Sous-total : dès qu'il y a des travaux supplémentaires, détaillés ou non
    const sousTotal = lot.lignes.some(ligneComptee)
      ? `<tr class="sous-total">
        <td class="des">${options.detailLignes ? `Sous-total ${lot.sansLot ? '' : `lot ${e(numeroLot(lot))}`}` : `Avec travaux supplémentaires`}</td>
        <td></td>
        ${casesPlusMoins(colonnes, lot.plus_moins)}
        <td class="m"><b>${euro(lot.total_lot_ht)}</b></td>
        ${casesPct(lot.plus_moins, lot.marche_base_ht)}
        ${options.ttc ? `<td class="m muet">${euro(lot.total_lot_ttc)}</td>` : ''}
      </tr>`
      : ''

    const prefecture = options.prefecture && lotDepasseMarge(lot, marge)
      ? `<tr class="prefecture"><td colspan="${nbCol}">${SYMBOLE_PREFECTURE}<b>${e(MENTION_PREFECTURE)}</b> — plus-values à ${signePct(lot.delta_pct)} du marché, pour ${e(libelleMarge(marge))} admis</td></tr>`
      : ''

    return `<tbody class="lot">${base}${options.sousTraitants ? sousTraitantsHtml(lot, nbCol) : ''}${detail}${sousTotal}${prefecture}</tbody>`
  }

  return `<section class="bloc">
  <h2>Marchés et travaux supplémentaires</h2>
  ${options.chiffresCles ? chiffresCles(totaux, affaire) : ''}
  <table>
    <colgroup><col class="c-des"><col class="c-ent"><col span="${nbCol - 2}"></colgroup>
    <thead><tr>
      <th rowspan="2">Lot / Désignation</th><th rowspan="2">Entreprise</th>
      ${CATEGORIES_FINANCIER.map(cat => `<th colspan="${regroupees?.[cat] ? 1 : 2}" class="cat pm-debut">${e(ENTETES_CAT[cat])}</th>`).join('')}
      <th rowspan="2" class="m">Total HT</th><th colspan="${nbPct}" class="cat pm-debut">%</th>${options.ttc ? '<th rowspan="2" class="m">Total TTC</th>' : ''}
    </tr><tr>
      ${colonnes.map(({ sens }) => (sens === 'plus' ? '<th class="m pm-debut">+ Plus</th>' : sens === 'moins' ? '<th class="m">− Moins</th>' : '<th class="c pm-debut">Net</th>')).join('')}
      ${pctSepare ? '<th class="m pm-debut">+ Plus</th><th class="m">− Moins</th>' : '<th class="c pm-debut">Net</th>'}
    </tr></thead>
    ${lots.length ? lots.map(lignesLot).join('') : `<tbody><tr><td colspan="${nbCol}" class="vide">Aucun lot</td></tr></tbody>`}
    <tfoot><tr>
      <td>TOTAL GÉNÉRAL</td><td></td>
      ${casesPlusMoins(colonnes, totaux.plus_moins)}
      <td class="m">${euro(totaux.total_general_ht)}</td>
      ${casesPct(totaux.plus_moins, totaux.marches_base_ht)}
      ${options.ttc ? `<td class="m">${euro(totaux.total_general_ttc)}</td>` : ''}
    </tr>${ligneCumul(totaux, regroupees, colonnes.length, nbPct + 1 + (options.ttc ? 1 : 0))}</tfoot>
  </table>
  ${marge != null ? `<p class="note">Marge admissible des plus-values : ${e(libelleMarge(marge))} du marché de chaque lot.</p>` : ''}
</section>`
}

// ─── Situations ──────────────────────────────────────────────────────────────

function blocSituations(suivi, options) {
  const { colonnes, lignes, totaux } = suivi
  const retenue = options.retenue
  const avancement = options.avancement
  // Colonne de l'avance seulement si un lot en a reçu une : vide, elle
  // prendrait la place d'une situation sur la feuille
  const avance = lignes.some(l => l.avance_ht)
  const entetesSituations = colonnes.map(s =>
    `<th class="m">${e(libelleSituation(s))}${s.date ? `<span class="ttc">${e(dateFr(s.date))}</span>` : ''}</th>`).join('')

  const caseSituation = (l, s) => {
    const c = l.montants[s.id]
    if (!c || c.montant_ht === null) return '<td class="m muet">—</td>'
    const ret = retenue && l.garantie === 'retenue'
      ? `<span class="ttc">${c.sans_retenue ? 'sans retenue' : `ret. ${e(formatEurosCentimes(c.retenue) ?? '0,00 €')}`}</span>`
      : ''
    return `<td class="m">${euro(c.montant_ht)}${ret}</td>`
  }
  const ecart = (l) => {
    if (l.avancement === null) return '<td class="m muet">—</td>'
    const fort = l.ecart !== null && Math.abs(l.ecart) > 10
    return `<td class="m${fort ? ' ecart' : ''}">${e(formatPourcent(l.avancement, 0))}</td>`
  }

  const corps = lignes.map(l => `<tr>
    <td class="des"><b>${e(libelleNumeroLot(l.lot))}</b><span class="ttc">${e(l.lot.entreprise?.raison_sociale ?? '')}</span></td>
    <td class="m"><b>${euro(l.marche_ht)}</b>${sousTtc(l.marche_ht, l.taux, options)}</td>
    ${avance ? (l.avance_ht ? `<td class="m">${euro(l.avance_ht)}</td>` : '<td class="m muet">—</td>') : ''}
    ${colonnes.map(s => caseSituation(l, s)).join('')}
    <td class="m"><b>${euro(l.cumul_ht)}</b>${sousTtc(l.cumul_ht, l.taux, options)}</td>
    <td class="m">${e(formatPourcent(l.pct))}</td>
    ${avancement ? ecart(l) : ''}
    <td class="m">${euro(l.reste_ht)}</td>
    ${retenue ? `<td class="m retenue">${l.garantie === 'retenue' ? euro(l.retenue_totale) : `<span class="ttc">${e(libelleGarantie(l.garantie))}</span>`}</td>` : ''}
  </tr>`).join('')

  const pied = `<tr>
    <td>TOTAL</td>
    <td class="m">${euro(totaux.marche_ht)}${options.ttc ? `<span class="ttc">${euro(totaux.marche_ttc)} TTC</span>` : ''}</td>
    ${avance ? `<td class="m">${euro(totaux.avance_ht)}</td>` : ''}
    ${colonnes.map(s => `<td class="m">${euro(totaux.par_situation[s.id]?.montant_ht)}${retenue && totaux.par_situation[s.id]?.retenue ? `<span class="ttc">ret. ${e(formatEurosCentimes(totaux.par_situation[s.id].retenue))}</span>` : ''}</td>`).join('')}
    <td class="m">${euro(totaux.cumul_ht)}</td>
    <td class="m">${e(formatPourcent(totaux.pct))}</td>
    ${avancement ? '<td></td>' : ''}
    <td class="m">${euro(totaux.reste_ht)}</td>
    ${retenue ? `<td class="m retenue">${euro(totaux.retenue_totale)}</td>` : ''}
  </tr>`

  return `<section class="bloc">
  <h2>Situations de travaux</h2>
  ${colonnes.length === 0 ? '<p class="note">Aucune situation saisie.</p>' : ''}
  <table>
    <thead><tr>
      <th>Lot / Entreprise</th><th class="m">Marché HT</th>${avance ? '<th class="m">Avance HT</th>' : ''}${entetesSituations}
      <th class="m">Cumul HT</th><th class="m">% facturé</th>${avancement ? '<th class="m">Avancement planning</th>' : ''}
      <th class="m">Reste HT</th>${retenue ? '<th class="m">Retenue prélevée</th>' : ''}
    </tr></thead>
    <tbody>${corps || `<tr><td colspan="${5 + colonnes.length + (avance ? 1 : 0) + (avancement ? 1 : 0) + (retenue ? 1 : 0)}" class="vide">Aucun lot</td></tr>`}</tbody>
    <tfoot>${pied}</tfoot>
  </table>
  ${avancement && lignes.some(l => l.ecart !== null && Math.abs(l.ecart) > 10) ? '<p class="note"><span class="ecart">En ambre</span> : plus de 10 points d’écart entre le facturé et l’avancement du planning.</p>' : ''}
</section>`
}

// ─── Fin de chantier ─────────────────────────────────────────────────────────

function blocFin(suivi, options) {
  const { lignes, totaux } = suivi
  const retenue = options.retenue
  const corps = lignes.map(l => `<tr>
    <td class="des"><b>${e(libelleNumeroLot(l.lot))}</b><span class="ttc">${e(l.lot.entreprise?.raison_sociale ?? '')}</span></td>
    <td class="m">${euro(l.marche_ht)}${sousTtc(l.marche_ht, l.taux, options)}</td>
    <td class="m">${euro(l.cumul_ht)}</td>
    <td class="m"><b>${l.dgd_ht === null ? '—' : euro(l.dgd_ht)}</b>${l.dgd_ht ? sousTtc(l.dgd_ht, l.taux, options) : ''}</td>
    <td class="c">${e(dateFr(l.dgd_recu_le)) || '—'}</td>
    <td class="c">${e(dateFr(l.dgd_transmis_le)) || '—'}</td>
    <td class="m${l.solde_ht !== null && l.solde_ht < 0 ? ' negatif' : ''}">${l.solde_ht === null ? '—' : e(formatEurosCentimes(l.solde_ht) ?? '0,00 €')}</td>
    ${retenue ? `<td>${e(libelleGarantie(l.garantie, l.retenue_pct))}</td><td class="m retenue">${l.garantie === 'retenue' ? euro(l.retenue_a_liberer) : '—'}</td>` : ''}
  </tr>`).join('')

  return `<section class="bloc">
  <h2>Fin de chantier</h2>
  <table>
    <thead><tr>
      <th>Lot / Entreprise</th><th class="m">Marché actualisé HT</th><th class="m">Situations cumulées HT</th>
      <th class="m">DGD HT</th><th class="c">Reçu le</th><th class="c">Transmis le</th><th class="m">Solde HT</th>
      ${retenue ? '<th>Garantie</th><th class="m">Retenue à libérer</th>' : ''}
    </tr></thead>
    <tbody>${corps || `<tr><td colspan="${retenue ? 9 : 7}" class="vide">Aucun lot</td></tr>`}</tbody>
    <tfoot><tr>
      <td>TOTAL</td><td class="m">${euro(totaux.marche_ht)}</td><td class="m">${euro(totaux.cumul_ht)}</td>
      <td class="m">${totaux.dgd_ht === null ? '—' : euro(totaux.dgd_ht)}</td><td></td><td></td>
      <td class="m">${totaux.solde_ht === null ? '—' : e(formatEurosCentimes(totaux.solde_ht) ?? '0,00 €')}</td>
      ${retenue ? `<td></td><td class="m retenue">${euro(totaux.retenue_totale)}</td>` : ''}
    </tr></tfoot>
  </table>
  <p class="note">Solde = DGD moins les situations de travaux.</p>
</section>`
}

// ─── Mise en page ────────────────────────────────────────────────────────────
//
// Chaque feuille porte un `.contenu` : sa plus grande réduction qui le fait
// tenir en largeur ET en hauteur est cherchée par dichotomie (élargir le
// contenu replie moins les textes, donc la hauteur change avec la largeur :
// une simple règle de trois ne suffit pas). Les mesures se font sans `zoom`,
// posé seulement à la fin. Écrit sans dépendance : part tel quel dans la page.
const SCRIPT = `
function tient(c, r, W, H) {
  c.style.width = (W / r) + 'px';
  return c.scrollWidth * r <= W + 1 && c.offsetHeight * r <= H;
}
function ajusterFeuilles(o) {
  var PX = 96 / 25.4;
  var W = (o.largeurMm - 2 * o.margeMm) * PX;
  // Un rien sous la zone imprimable : un arrondi ne doit jamais pousser une
  // feuille sur la suivante (elle imprimerait une page blanche)
  var H = Math.floor((o.hauteurMm - 2 * o.margeMm) * PX) - 3;
  var feuilles = document.querySelectorAll('.feuille');
  var reductionMin = 1;
  for (var i = 0; i < feuilles.length; i++) {
    var f = feuilles[i], c = f.querySelector('.contenu');
    f.style.width = W + 'px';
    f.style.height = H + 'px';
    c.style.zoom = '';
    var r = 1;
    if (!tient(c, 1, W, H)) {
      var bas = 0.02, haut = 1;
      for (var k = 0; k < 18; k++) {
        var milieu = (bas + haut) / 2;
        if (tient(c, milieu, W, H)) bas = milieu; else haut = milieu;
      }
      r = bas;
    }
    c.style.width = (W / r) + 'px';
    c.style.zoom = r < 1 ? r : '';
    // Le zoom appliqué arrondit autrement que la mesure : un ou deux pixels
    // de trop couperaient le bas du tableau
    for (var n = 0; n < 20 && r > 0.02; n++) {
      var rect = c.getBoundingClientRect();
      if (rect.height <= H && rect.width <= W + 1) break;
      r = r * 0.99;
      c.style.width = (W / r) + 'px';
      c.style.zoom = r;
    }
    if (r < reductionMin) reductionMin = r;
  }
  if (feuilles.length) feuilles[feuilles.length - 1].style.breakAfter = 'auto';
  return { pages: feuilles.length, reduction: reductionMin };
}`

function scriptFin({ largeurMm, hauteurMm, apercu }) {
  const options = `{ largeurMm: ${Number(largeurMm)}, hauteurMm: ${Number(hauteurMm)}, margeMm: ${MARGE_PAGE_MM} }`
  // Même message que l'aperçu des plannings : la fenêtre d'export le lit
  const finale = apercu
    ? `function envoyerMesure() { resultat = ajusterFeuilles(${options}); parent.postMessage({ apercuPlanning: true, hauteur: Math.ceil(document.body.scrollHeight), pages: resultat.pages, reduction: resultat.reduction }, '*'); }
envoyerMesure();
window.addEventListener('load', envoyerMesure);`
    : `var imprime = false;
function imprimer() { if (imprime) return; imprime = true; ajusterFeuilles(${options}); setTimeout(function () { window.print(); }, 300); }
window.addEventListener('load', imprimer);
setTimeout(imprimer, 2000);`
  return `${SCRIPT}
var resultat = ajusterFeuilles(${options});
${finale}`
}

const STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 8pt; color: #1F1B17; background: white; }
  .feuille { position: relative; overflow: hidden; break-after: page; page-break-after: always; }
  .contenu { display: flow-root; }

  .header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 5mm; padding-bottom: 3mm; border-bottom: 1.5px solid ${VERT}; }
  .logo { height: 14mm; width: auto; }
  .header-right { text-align: right; flex-shrink: 0; }
  .header-title { font-size: 12pt; font-weight: bold; margin-bottom: 1.5mm; }
  .header-sub { font-size: 7.5pt; color: #5E5854; line-height: 1.6; }
  .header-date { font-size: 7.5pt; color: ${VERT}; font-weight: bold; margin-top: 1mm; }
  .texte-entete { flex: 1; min-width: 0; margin: 0 8mm; font-size: 8.5pt; line-height: 1.45; }
  .texte-pied { margin-top: 4mm; font-size: 8.5pt; line-height: 1.45; }
  .texte-entete ul, .texte-entete ol, .texte-pied ul, .texte-pied ol { padding-left: 5mm; }
  .texte-entete p, .texte-pied p { margin: 0 0 1mm; }

  .bloc { margin-bottom: 6mm; }
  .bloc:last-child { margin-bottom: 0; }
  h2 { font-size: 10pt; color: ${VERT}; margin-bottom: 2.5mm; text-transform: uppercase; letter-spacing: 0.04em; }
  .note { font-size: 7pt; color: #9C9591; margin-top: 1.5mm; }

  .cartes { display: flex; gap: 2mm; margin-bottom: 3mm; }
  .carte { flex: 1; background: #FAF7F2; padding: 2mm 2.5mm; }
  .carte.alerte { background: #FEF3C7; color: #92400E; }
  .carte-libelle { font-size: 6.5pt; color: #9C9591; text-transform: uppercase; letter-spacing: 0.05em; }
  .carte-valeur { font-size: 10pt; font-weight: bold; margin-top: 0.8mm; white-space: nowrap; }
  .carte-sous { font-size: 7pt; color: #5E5854; margin-top: 0.5mm; }

  table { width: 100%; border-collapse: collapse; }
  th { font-size: 6.5pt; font-weight: bold; color: #5E5854; text-transform: uppercase; letter-spacing: 0.04em; text-align: left; padding: 1.5mm 1.5mm; border-bottom: 1px solid #1F1B17; vertical-align: bottom; }
  td { padding: 1.1mm 1.5mm; border-bottom: 0.5px solid #E5E1DC; vertical-align: top; }
  .m { text-align: right; white-space: nowrap; }
  .c { text-align: center; white-space: nowrap; }
  .muet { color: #9C9591; }
  .ttc { display: block; font-size: 6.5pt; color: #9C9591; font-weight: normal; text-transform: none; letter-spacing: 0; }
  .c-des { width: 28%; }
  .c-ent { width: 12%; }
  th.cat { text-align: center; border-bottom: 0.5px solid #9C9591; padding-bottom: 0.8mm; }
  thead tr + tr th { padding-top: 1.8mm; }
  .pv { color: #B8412C; }
  .mv { color: #2A8A4E; }
  tfoot tr.cumul td { border-top: 0.5px solid #CFCAC4; background: white; font-weight: normal; font-size: 7.5pt; color: #5E5854; }
  tr.cumul .cumul-bloc { margin-left: 5mm; font-weight: bold; }
  tr.cumul .cumul-libelle { font-size: 6.5pt; font-weight: bold; color: #9C9591; text-transform: uppercase; letter-spacing: 0.04em; }
  tr.cumul .pct-cumul { font-weight: normal; color: #9C9591; }
  .pm-debut { border-left: 0.5px solid #E5E1DC; }
  tbody.lot { break-inside: avoid; }
  tr.base td { background: #FAFDF7; border-top: 0.5px solid #CFCAC4; }
  tr.base.vide td { color: #9C9591; }
  tr.st td { font-size: 7pt; color: #5E5854; padding-left: 5mm; background: #FAFDF7; }
  tr.ligne td { font-size: 7.5pt; }
  tr.ligne td.des { padding-left: 5mm; }
  tr.refuse td { color: #9C9591; text-decoration: line-through; }
  tr.non-comptee td { color: #9C9591; }
  tr.sous-total td { background: rgba(42,138,78,0.10); color: ${VERT}; font-weight: bold; }
  tr.sous-total td.des { padding-left: 5mm; }
  tfoot td { font-weight: bold; border-top: 1.5px solid #1F1B17; border-bottom: none; background: #F4F9F5; }
  .statut { display: inline-block; font-size: 6pt; padding: 0 1.2mm; border-radius: 1mm; white-space: nowrap; text-decoration: none; }
  .s-avenant_signe { background: rgba(42,138,78,0.12); color: ${VERT}; }
  .s-devis_valide { background: rgba(232,96,44,0.10); color: #993C1D; }
  .s-en_attente { background: #FEF3C7; color: #92400E; }
  .s-refuse { background: #F1EFE8; color: #9C9591; }
  .cat { font-size: 6pt; color: #9C9591; white-space: nowrap; }
  .ref { display: block; font-size: 6.5pt; color: #5E5854; }
  .commentaire { font-size: 6.5pt; color: #5E5854; font-style: italic; }
  .retenue { color: #92400E; }
  .ecart { color: #92400E; background: #FFFBEB; font-weight: bold; }
  .negatif { color: #B8412C; }
  .depasse { color: #E8602C; font-weight: bold; }
  svg.pref { width: 1.15em; height: 1.15em; vertical-align: -0.2em; margin-right: 0.8mm; }
  tr.prefecture td { background: #FFF4EC; color: #9A3412; font-size: 7.5pt; padding-left: 5mm; border-bottom: 0.5px solid #F5C9AE; }
  tr.prefecture svg.pref { color: #E8602C; }
  .vide { color: #9C9591; text-align: center; font-style: italic; }
`

/**
 * La page complète.
 * @param affaire    nom, code_affaire, moa_nom, seuil_aleas_pct
 * @param tableau    buildTableau
 * @param suivi      suiviSituations
 * @param onglets    { marches, situations, fin } cochés
 * @param uneFeuille tout sur une feuille, sinon une feuille par onglet
 * @param options    informations affichées (OPTIONS_PDF)
 * @param regroupees catégories regroupées en une colonne, comme à l'écran
 * @param situationsDisponibles faux sans la migration 086
 * @param texteEntete / textePied  HTML saisi (nettoyé ici)
 * @param dateEdition  'AAAA-MM-JJ' (aujourd'hui par défaut)
 * @param origine    adresse du site, pour le logo
 */
export function htmlSuiviFinancier({
  affaire = {}, tableau, suivi, onglets = {}, uneFeuille = false,
  options: optionsSaisies = {}, situationsDisponibles = true, regroupees = {},
  largeurMm, hauteurMm, texteEntete = '', textePied = '',
  dateEdition = null, apercu = false, origine = globalThis.location?.origin ?? '',
}) {
  const options = { ...OPTIONS_DEFAUT, ...optionsSaisies }
  const retenus = ongletsRetenus(onglets, { situationsDisponibles })
  const blocs = retenus.map(id => {
    if (id === 'marches') return blocMarches(tableau, affaire, options, lireRegroupement(regroupees))
    if (id === 'situations') return blocSituations(suivi, options)
    return blocFin(suivi, options)
  })

  const entete = estVide(texteEntete) ? '' : nettoyerHtml(texteEntete)
  const pied = estVide(textePied) ? '' : nettoyerHtml(textePied)
  const aujourdHui = dateEdition ?? new Date().toISOString().slice(0, 10)
  const nom = e(affaire?.nom ?? '')
  const header = `<div class="header">
    <img src="${e(origine)}/Logo_JGA_Archi.jpg" class="logo" alt="JGA" onerror="this.style.display='none'" />
    ${entete ? `<div class="texte-entete">${entete}</div>` : ''}
    <div class="header-right">
      <div class="header-title">Suivi financier du chantier — ${nom}</div>
      <div class="header-sub">
        ${affaire?.moa_nom ? `Maître d’ouvrage : ${e(affaire.moa_nom)}<br>` : ''}
        ${affaire?.code_affaire ? `Référence : ${e(affaire.code_affaire)}` : ''}
      </div>
      <div class="header-date">Situation au ${e(dateFr(aujourdHui))}</div>
    </div>
  </div>`
  const finFeuille = pied ? `<div class="texte-pied">${pied}</div>` : ''
  const feuille = (contenu) => `<div class="feuille"><div class="contenu">${header}${contenu}${finFeuille}</div></div>`

  const feuilles = blocs.length === 0
    ? ''
    : uneFeuille
      ? feuille(blocs.join(''))
      : blocs.map(feuille).join('')

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Suivi financier — ${nom}</title>
<style>
  @page { size: ${Number(largeurMm)}mm ${Number(hauteurMm)}mm; margin: ${MARGE_PAGE_MM}mm; }
  ${STYLE}
  ${apercu ? STYLE_APERCU : ''}
</style>
</head>
<body>
${feuilles}
<script>
${scriptFin({ largeurMm, hauteurMm, apercu })}
</script>
</body>
</html>`
}

/** Page de l'aperçu de la fenêtre d'export : la même, sans impression. */
export function htmlApercuFinancier(params) {
  return htmlSuiviFinancier({ ...params, apercu: true })
}

/** Ouvre la page dans une fenêtre et lance l'impression. */
export function imprimerSuiviFinancier(params) {
  const fenetre = window.open('', '_blank')
  if (!fenetre) { alert('Autorisez les fenêtres surgissantes pour exporter en PDF.'); return }
  fenetre.document.write(htmlSuiviFinancier(params))
  fenetre.document.close()
}
