// ─── Tableau du suivi financier d'un chantier : logique pure ────────────────
//
// À partir des lots, des lignes et des fiches de travaux modificatifs : le
// tableau affiché et ses totaux. Rien n'y disparaît — une ligne sans lot se
// range en fin de tableau plutôt que de peser sur le total sans se montrer.
// Chaque lot a son taux de TVA (migration 086), à défaut celui de l'affaire :
// le TTC général est la somme des TTC des lots.

import { tauxDuLot } from './situationsLogique'
import { CATEGORIES_FINANCIER } from './categoriesFinancier'
import { detailLigne } from './detailDevisLogique'

// Les trois catégories de travaux supplémentaires, dans l'ordre des colonnes
export { CATEGORIES_FINANCIER }

// Une ligne pèse sur les totaux si elle n'est pas refusée et si sa case n'est
// pas décochée (migration 089, demande de l'agence : une entreprise remet
// parfois deux devis au choix, seul celui retenu compte). Sans la colonne,
// `comptee` est absent : la ligne compte, comme avant.
export const ligneComptee = (ligne) => ligne.statut !== 'refuse' && ligne.comptee !== false

// Un même devis peut porter une plus-value et une moins-value (demande de
// l'agence, 2026-12-18 ; migration 092). `montant_ht` reste le **net** — tout
// ce qui additionne (totaux, situations, FTM, Excel) le lit sans changer — et
// `moins_value_ht` (positif) garde la part retirée quand il y en a une. Sans
// elle, le signe du net dit de quel côté est la ligne, comme avant.
export function partsLigne(ligne) {
  const net = Number(ligne?.montant_ht ?? 0) || 0
  const mv = Number(ligne?.moins_value_ht ?? 0) || 0
  if (mv > 0) return { plus: net + mv, moins: -mv }
  return net > 0 ? { plus: net, moins: 0 } : { plus: 0, moins: net }
}

// Ce qu'on écrit d'après les deux montants saisis (positifs) : la part
// moins-value n'est gardée à part que si la ligne a les deux — une ligne d'un
// seul côté s'écrit comme avant, et marche sans la migration 092.
export function montantsDepuisParts(plus, moins) {
  const p = Math.abs(Number(plus) || 0)
  const m = Math.abs(Number(moins) || 0)
  return { montant_ht: Math.round((p - m) * 100) / 100, moins_value_ht: p > 0 && m > 0 ? m : null }
}

// Saisie des montants d'une ligne (demande de l'agence, 2026-12-18) : trois
// champs liés par net = plus-value − moins-value. Le devis donne souvent son
// net et l'une des deux parts : les deux derniers champs touchés font foi, le
// troisième se calcule. Un seul champ rempli vaut une ligne d'un seul côté.
export const CHAMPS_MONTANT = ['plus', 'moins', 'net']

const nombreSaisi = (v) => {
  if (v === '' || v == null) return 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const auCentime = (x) => Math.round(x * 100) / 100

export function etatMontantsInitial(ligne) {
  if (!ligne) return resoudreMontants({ plus: '', moins: '', net: '' }, [])
  const { plus, moins } = partsLigne(ligne)
  const saisis = [plus ? 'plus' : null, moins ? 'moins' : null].filter(Boolean)
  return resoudreMontants({ plus: plus ? String(plus) : '', moins: moins ? String(-moins) : '', net: '' }, saisis)
}

// `champ` vient d'être modifié : il passe en tête des champs qui font foi ;
// vidé, il n'en fait plus partie.
export function saisirMontant(etat, champ, valeur) {
  const autres = etat.saisis.filter(c => c !== champ)
  const saisis = String(valeur ?? '').trim() === '' ? autres : [...autres, champ].slice(-2)
  return resoudreMontants({ ...etat.valeurs, [champ]: valeur }, saisis)
}

function resoudreMontants(valeurs, saisis) {
  const lu = (c) => c === 'net' ? nombreSaisi(valeurs.net) : Math.abs(nombreSaisi(valeurs[c]))
  const a = (c) => saisis.includes(c)
  let plus = null, moins = null, net = null
  if (saisis.length === 2) {
    if (!a('net')) { plus = lu('plus'); moins = lu('moins'); net = plus - moins }
    else if (!a('moins')) { plus = lu('plus'); net = lu('net'); moins = plus - net }
    else { moins = lu('moins'); net = lu('net'); plus = net + moins }
  } else if (saisis.length === 1) {
    if (a('plus')) { plus = lu('plus'); net = plus }
    else if (a('moins')) { moins = lu('moins'); net = -moins }
    else {
      net = lu('net')
      if (net < 0) moins = -net
      else plus = net
    }
  }
  const nombres = {
    plus: plus == null ? null : auCentime(plus),
    moins: moins == null ? null : auCentime(moins),
    net: net == null ? null : auCentime(net),
  }
  const calcules = CHAMPS_MONTANT.filter(c => !saisis.includes(c))
  const affiches = { ...valeurs }
  for (const c of calcules) {
    const x = nombres[c]
    // Une part nulle reste vide : la ligne est alors d'un seul côté
    affiches[c] = x == null || (c !== 'net' && x === 0) ? '' : String(x)
  }
  let erreur = null
  if (nombres.moins != null && nombres.moins < 0) erreur = 'Le net dépasse la plus-value : la moins-value calculée serait négative.'
  else if (nombres.plus != null && nombres.plus < 0) erreur = 'La baisse nette dépasse la moins-value : la plus-value calculée serait négative.'
  return {
    valeurs: affiches,
    saisis,
    calcules,
    plus: nombres.plus ?? 0,
    moins: nombres.moins ?? 0,
    net: nombres.net ?? 0,
    vide: saisis.length === 0,
    erreur,
  }
}

// Plus-values et moins-values de chaque catégorie, séparées en colonnes :
// dans une seule, une moins-value effaçait une plus-value de même montant.
// `moins` est négatif ou nul. Les lignes reçues sont déjà celles qui comptent.
export function plusMoinsValues(lignes) {
  const pm = Object.fromEntries(CATEGORIES_FINANCIER.map(c => [c, { plus: 0, moins: 0 }]))
  for (const l of lignes ?? []) {
    // Un devis détaillé (migration 099) compte poste par poste : ses postes
    // peuvent relever de catégories différentes
    const postes = detailLigne(l)
    for (const part of postes.length ? postes : [l]) {
      const cat = pm[part.categorie]
      if (!cat) continue
      const { plus, moins } = partsLigne(part)
      cat.plus += plus
      cat.moins += moins
    }
  }
  return pm
}

const netCategorie = (pm, cat) => auCentime(pm[cat].plus + pm[cat].moins)

// Ce qui reste à faire, pour la colonne Statut du total général : seules les
// lignes comptées (un devis écarté n'attend plus rien)
export function resteAFaire(lots) {
  const lignes = (lots ?? []).flatMap(l => l.lignes ?? []).filter(ligneComptee)
  return {
    aValider: lignes.filter(l => l.statut === 'en_attente').length,
    aSigner: lignes.filter(l => l.statut === 'devis_valide').length,
  }
}

/** « 3 à valider », « 2 à signer » ; rien quand il ne reste rien. */
export function libellesResteAFaire({ aValider = 0, aSigner = 0 } = {}) {
  return [aValider ? `${aValider} à valider` : null, aSigner ? `${aSigner} à signer` : null].filter(Boolean)
}

// Une catégorie peut être regroupée en une seule colonne, le net (demande de
// l'agence, 2026-12-18 : bouton à côté de son titre, repris dans le PDF).
// `regroupees` : { aleas: true, … } ; une catégorie absente reste séparée.
// Deux réglages de plus, sur le même modèle : `cumul` (rangée des travaux
// supplémentaires toutes catégories, sous le total ; séparée par défaut) et
// `pct` (colonne % ; regroupée par défaut, le % net comme avant).
// Et `unique` (demande de l'agence, 2026-12-19) : les trois catégories dans
// une seule colonne, par défaut — séparées, cinq cases sur six restaient
// vides à chaque ligne. Les réglages par catégorie ne servent que séparé.
export function lireRegroupement(brut) {
  const r = {}
  for (const c of CATEGORIES_FINANCIER) r[c] = brut?.[c] === true
  r.unique = brut?.unique !== false
  r.cumul = brut?.cumul === true
  r.pct = brut?.pct !== false
  return r
}

/** Plus-values et moins-values toutes catégories confondues. */
export function cumulPlusMoins(pm) {
  let plus = 0
  let moins = 0
  for (const c of CATEGORIES_FINANCIER) {
    plus += pm?.[c]?.plus ?? 0
    moins += pm?.[c]?.moins ?? 0
  }
  return { plus, moins, net: plus + moins }
}

/** Les mêmes, en % du marché de base (0 sans marché). */
export function pourcentsPlusMoins(pm, marcheBase) {
  const { plus, moins, net } = cumulPlusMoins(pm)
  const pct = (v) => (marcheBase > 0 ? (v / marcheBase) * 100 : 0)
  return { plus: pct(plus), moins: pct(moins), net: pct(net) }
}

/** Les colonnes des travaux supplémentaires, dans l'ordre : { cat, sens }, sens plus / moins / net. */
export function colonnesTravaux(regroupees) {
  if (regroupees?.unique) return [{ cat: 'toutes', sens: 'unique' }]
  return CATEGORIES_FINANCIER.flatMap(cat => (regroupees?.[cat]
    ? [{ cat, sens: 'net' }]
    : [{ cat, sens: 'plus' }, { cat, sens: 'moins' }]))
}

/** Le montant d'une case : la plus-value, la moins-value, ou leur somme. */
export function valeurCase(pm, cat, sens) {
  const p = pm?.[cat]
  if (!p) return 0
  return sens === 'net' ? p.plus + p.moins : p[sens] ?? 0
}

// Les montants à écrire dans une case : { cat, v }. Dans la colonne unique,
// une ligne écrit chacune de ses parts sous la couleur de sa catégorie ; un
// total n'y écrit que son net, sans catégorie (`cat` nul).
export function montantsCase(pm, { cat, sens }, { total = false } = {}) {
  if (sens !== 'unique') {
    const v = valeurCase(pm, cat, sens)
    return v ? [{ cat, v }] : []
  }
  if (total) {
    const v = auCentime(cumulPlusMoins(pm).net)
    return v ? [{ cat: null, v }] : []
  }
  return CATEGORIES_FINANCIER.flatMap(c => [pm?.[c]?.plus, pm?.[c]?.moins].filter(Boolean).map(v => ({ cat: c, v })))
}

// Somme de plusieurs tableaux de `plusMoinsValues` (sous-totaux → total général)
function additionnerPlusMoins(liste) {
  const pm = plusMoinsValues([])
  for (const p of liste) {
    for (const c of CATEGORIES_FINANCIER) {
      pm[c].plus += p?.[c]?.plus ?? 0
      pm[c].moins += p?.[c]?.moins ?? 0
    }
  }
  return pm
}

export function buildTableau(lotsData, lignesData, ftmsData, tva, sousTraitantsData = []) {
  // Le lien fiche ↔ ligne se lit des deux côtés : par `ligne_financiere_id`
  // sur la fiche, et par `ftm_id` sur la ligne. L'un des deux peut manquer sur
  // d'anciennes données ; le numéro de fiche doit s'afficher quand même.
  const ftmByLfId = {}
  const ftmParId = {}
  for (const f of ftmsData ?? []) {
    ftmParId[f.id] = f
    if (f.ligne_financiere_id) {
      ftmByLfId[f.ligne_financiere_id] = { ftm_id: f.id, ftm_numero: f.numero }
    }
  }
  const ficheDe = (ligne) => ftmByLfId[ligne.id]
    ?? (ligne.ftm_id && ftmParId[ligne.ftm_id]
      ? { ftm_id: ligne.ftm_id, ftm_numero: ftmParId[ligne.ftm_id].numero }
      : {})

  const lots = lotsData.map(lot => {
    const le = lot.lot_entreprises?.[0] ?? null
    const marche_base_ht = Number(le?.montant_marche_ht ?? 0)
    const taux = tauxDuLot(le, tva)

    const allLignes = lignesData
      .filter(l => l.lot_id === lot.id)
      .map(l => ({ ...l, ...ficheDe(l) }))
      .sort((a, b) => a.ordre - b.ordre)

    const activeLignes = allLignes.filter(ligneComptee)

    const plus_moins = plusMoinsValues(activeLignes)

    const total_aleas_ht       = netCategorie(plus_moins, 'aleas')
    const total_adaptation_ht  = netCategorie(plus_moins, 'adaptation_moe')
    const total_mo_ht          = netCategorie(plus_moins, 'demande_mo')
    const total_supplements_ht = total_aleas_ht + total_adaptation_ht + total_mo_ht
    const total_lot_ht         = marche_base_ht + total_supplements_ht
    const delta_pct            = marche_base_ht > 0 ? (total_supplements_ht / marche_base_ht) * 100 : 0

    return {
      id: lot.id,
      numero: lot.numero,
      numero_affiche: lot.numero_affiche ?? null,
      nom: lot.nom,
      ordre: lot.ordre,
      entreprise: le?.entreprises ?? null,
      lot_entreprise_id: le?.id ?? null,
      taux_tva: taux,
      taux_tva_propre: le?.taux_tva != null ? Number(le.taux_tva) : null,
      garantie: le?.garantie ?? 'retenue',
      retenue_pct: le?.retenue_pct != null ? Number(le.retenue_pct) : 5,
      dgd_montant_ht: le?.dgd_montant_ht != null ? Number(le.dgd_montant_ht) : null,
      dgd_recu_le: le?.dgd_recu_le ?? null,
      dgd_transmis_le: le?.dgd_transmis_le ?? null,
      avance_ht: le?.avance_ht != null ? Number(le.avance_ht) : null,
      // Sans la migration 094, la fiche du marché ne porte pas la colonne
      avance_disponible: !!le && 'avance_ht' in le,
      sous_traitants: (sousTraitantsData ?? [])
        .filter(st => st.lot_id === lot.id)
        .sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0)),
      marche_base_ht,
      marche_base_ttc: marche_base_ht * taux,
      lignes: allLignes,
      plus_moins,
      total_aleas_ht,
      total_adaptation_ht,
      total_mo_ht,
      total_supplements_ht,
      total_lot_ht,
      total_lot_ttc: total_lot_ht * taux,
      delta_pct,
    }
  })

  // Lignes sans lot : une fiche de travaux peut naître d'une remarque qui n'en
  // désigne aucun. Elles se rangent en fin de tableau plutôt que de disparaître
  // du suivi tout en pesant sur le total.
  const lignesSansLot = lignesData
    .filter(l => !l.lot_id)
    .map(l => ({ ...l, ...ficheDe(l) }))
    .sort((a, b) => a.ordre - b.ordre)
  const actives = lignesSansLot.filter(ligneComptee)

  if (lignesSansLot.length > 0) {
    const plus_moins = plusMoinsValues(actives)
    const total_aleas_ht = netCategorie(plus_moins, 'aleas')
    const total_adaptation_ht = netCategorie(plus_moins, 'adaptation_moe')
    const total_mo_ht = netCategorie(plus_moins, 'demande_mo')
    const total_supplements_ht = total_aleas_ht + total_adaptation_ht + total_mo_ht
    lots.push({
      id: 'sans-lot', numero: null, nom: 'Sans lot attribué', ordre: 9999,
      sansLot: true, entreprise: null, taux_tva: tva, sous_traitants: [],
      marche_base_ht: 0, marche_base_ttc: 0,
      lignes: lignesSansLot,
      plus_moins,
      total_aleas_ht, total_adaptation_ht, total_mo_ht, total_supplements_ht,
      total_lot_ht: total_supplements_ht,
      total_lot_ttc: total_supplements_ht * tva,
      delta_pct: 0,
    })
  }

  const sum = (key) => lots.reduce((s, l) => s + l[key], 0)
  const marches_base_ht       = sum('marche_base_ht')
  const total_aleas_ht        = sum('total_aleas_ht')
  const total_adaptation_ht   = sum('total_adaptation_ht')
  const total_mo_ht           = sum('total_mo_ht')
  const total_supplements_ht  = sum('total_supplements_ht')
  const total_general_ht      = sum('total_lot_ht')

  const totaux = {
    marches_base_ht,
    total_aleas_ht,
    total_adaptation_ht,
    total_mo_ht,
    total_supplements_ht,
    total_general_ht,
    total_general_ttc: sum('total_lot_ttc'),
    plus_moins: additionnerPlusMoins(lots.map(l => l.plus_moins)),
    delta_pct: marches_base_ht > 0 ? (total_supplements_ht / marches_base_ht) * 100 : 0,
    alea_budget_pct: marches_base_ht > 0 ? (total_aleas_ht / marches_base_ht) * 100 : 0,
  }

  return { lots, totaux }
}
