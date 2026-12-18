// ─── Situations de travaux, retenue de garantie, DGD : logique pure ─────────
//
// Reprend le tableau de suivi que l'agence tenait sous Excel (conception
// docs/superpowers/specs/2026-12-06-suivi-financier-situations-design.md),
// sans ses formules recopiées à la main d'un lot à l'autre : chaque calcul
// est fait ici, une fois, pour tous les lots. Pur
// (tests/financier-situations.test.js).
//
// Montants en HT ; le TTC suit au taux du lot (migration 086), à défaut à
// celui de l'affaire. La retenue de garantie se compte sur le TTC.

const arrondi = (n) => Math.round(n * 100) / 100
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

export const GARANTIES = [
  { code: 'retenue', libelle: 'Retenue de garantie' },
  { code: 'caution', libelle: 'Caution bancaire' },
  { code: 'aucune', libelle: 'Aucune' },
]

export function libelleGarantie(code, pct = 5) {
  if (code === 'retenue') return `Retenue de garantie ${libellePourcent(pct)}`
  return GARANTIES.find(g => g.code === code)?.libelle ?? GARANTIES[0].libelle
}

/** Taux du lot (multiplicateur, 1,2 pour 20 %), à défaut celui de l'affaire. */
export function tauxDuLot(lotEntreprise, tvaAffaire = 1.2) {
  const t = nombre(lotEntreprise?.taux_tva)
  return t !== null && t >= 1 && t < 2 ? t : tvaAffaire
}

function libellePourcent(p) {
  const n = Math.round(Number(p) * 100) / 100
  return `${String(n).replace('.', ',')} %`
}

/** « 20 % », « 5,5 % » pour un multiplicateur. */
export function libelleTva(taux) {
  return libellePourcent((Number(taux) - 1) * 100)
}

/**
 * Taux tapé dans un champ (« 10 », « 5,5 », « 20 % ») → multiplicateur.
 * Vide → null (le taux de l'affaire s'applique). Illisible → undefined.
 */
export function lireTauxSaisi(texte) {
  const t = String(texte ?? '').replace('%', '').replace(',', '.').trim()
  if (t === '') return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0 || n >= 100) return undefined
  return Math.round((1 + n / 100) * 10000) / 10000
}

/** Les situations dans l'ordre de leur numéro. */
export function ordonnerSituations(situations) {
  return [...(situations ?? [])].sort((a, b) => a.numero - b.numero)
}

/** Numéro de la prochaine situation : la suivante de la plus grande. */
export function prochainNumero(situations) {
  return (situations ?? []).reduce((m, s) => Math.max(m, s.numero ?? 0), 0) + 1
}

/** « Situation n°03 » */
export function libelleSituation(situation) {
  return `Situation n°${String(situation?.numero ?? '').padStart(2, '0')}`
}

/**
 * Le suivi des situations, lot par lot.
 *
 * @param lots        lots de `buildTableau` (marché actualisé = total_lot_ht,
 *                    taux_tva, garantie, retenue_pct, avance_ht, dgd_*) ; la ligne
 *                    « Sans lot attribué » est écartée : rien ne s'y facture
 * @param situations  colonnes (id, numero, date)
 * @param cases       situations_lots (situation_id, lot_id, montant_ht, sans_retenue)
 * @param avancements avancementParLot du planning ([{ lot_id, realise }])
 */
export function suiviSituations(lots, situations, cases, { avancements = [] } = {}) {
  const colonnes = ordonnerSituations(situations)
  const parCle = new Map((cases ?? []).map(c => [`${c.situation_id}|${c.lot_id}`, c]))
  const avancementDe = new Map((avancements ?? []).map(a => [a.lot_id, a.realise]))

  const lignes = (lots ?? []).filter(l => !l.sansLot).map(lot => {
    const taux = lot.taux_tva ?? 1.2
    const pct = lot.retenue_pct ?? 5
    const retenue = lot.garantie === 'retenue' || lot.garantie == null
    const marche_ht = arrondi(lot.total_lot_ht ?? 0)
    const marche_ttc = arrondi(marche_ht * taux)

    // L'avance compte dans le facturé, sans retenue (demande de l'agence)
    const avance_ht = nombre(lot.avance_ht)
    const montants = {}
    let cumul_ht = avance_ht ?? 0
    let retenue_totale = 0
    for (const s of colonnes) {
      const c = parCle.get(`${s.id}|${lot.id}`)
      const montant_ht = nombre(c?.montant_ht)
      const sans_retenue = !!c?.sans_retenue
      const ret = retenue && !sans_retenue && montant_ht ? arrondi(montant_ht * taux * pct / 100) : 0
      montants[s.id] = { case_id: c?.id ?? null, montant_ht, sans_retenue, retenue: ret }
      cumul_ht += montant_ht ?? 0
      retenue_totale += ret
    }
    cumul_ht = arrondi(cumul_ht)
    retenue_totale = arrondi(retenue_totale)

    const pctFacture = marche_ht > 0 ? (cumul_ht / marche_ht) * 100 : null
    const avancement = avancementDe.has(lot.id) ? avancementDe.get(lot.id) : null
    const dgd = nombre(lot.dgd_montant_ht)

    return {
      lot_id: lot.id,
      lot,
      taux,
      garantie: lot.garantie ?? 'retenue',
      retenue_pct: pct,
      marche_ht,
      marche_ttc,
      avance_ht,
      montants,
      cumul_ht,
      pct: pctFacture,
      reste_ht: arrondi(marche_ht - cumul_ht),
      retenue_totale,
      // Ce que la retenue représentera sur tout le marché actualisé
      retenue_attendue: retenue ? arrondi(marche_ttc * pct / 100) : 0,
      avancement,
      // Facturé plus vite que le chantier n'avance (positif) ou l'inverse
      ecart: pctFacture !== null && avancement !== null ? Math.round(pctFacture - avancement) : null,
      dgd_ht: dgd,
      dgd_recu_le: lot.dgd_recu_le ?? null,
      dgd_transmis_le: lot.dgd_transmis_le ?? null,
      solde_ht: dgd !== null ? arrondi(dgd - cumul_ht) : null,
      retenue_a_liberer: retenue_totale,
    }
  })

  const somme = (cle) => arrondi(lignes.reduce((s, l) => s + (l[cle] ?? 0), 0))
  const par_situation = {}
  for (const s of colonnes) {
    par_situation[s.id] = {
      montant_ht: arrondi(lignes.reduce((t, l) => t + (l.montants[s.id].montant_ht ?? 0), 0)),
      retenue: arrondi(lignes.reduce((t, l) => t + l.montants[s.id].retenue, 0)),
    }
  }
  const marche_ht = somme('marche_ht')
  const cumul_ht = somme('cumul_ht')
  const avecDgd = lignes.filter(l => l.dgd_ht !== null)

  return {
    colonnes,
    lignes,
    totaux: {
      marche_ht,
      marche_ttc: somme('marche_ttc'),
      avance_ht: somme('avance_ht'),
      cumul_ht,
      pct: marche_ht > 0 ? (cumul_ht / marche_ht) * 100 : null,
      reste_ht: arrondi(marche_ht - cumul_ht),
      retenue_totale: somme('retenue_totale'),
      retenue_attendue: somme('retenue_attendue'),
      par_situation,
      dgd_ht: avecDgd.length ? arrondi(avecDgd.reduce((s, l) => s + l.dgd_ht, 0)) : null,
      solde_ht: avecDgd.length ? arrondi(avecDgd.reduce((s, l) => s + l.solde_ht, 0)) : null,
    },
  }
}

/**
 * Montant tapé dans une case de situation : nombre au centime, ou null pour
 * vider la case. Accepte « 12 345,67 », « 12345.67 ». Illisible → undefined.
 */
export function lireMontantSaisi(texte) {
  const t = String(texte ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? arrondi(n) : undefined
}

/** Pourcentage arrondi pour l'affichage : « 49,7 % ». */
export function formatPourcent(p, decimales = 1) {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—'
  return `${p.toFixed(decimales).replace('.', ',')} %`
}
