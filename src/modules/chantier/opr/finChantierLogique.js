// ─── Fin de chantier d'un lot : réception, levée des réserves, DOE ───────────
//
// Tableau que l'agence tenait sous Excel à côté du suivi financier (migration
// 086, table `fin_chantier_lots`). Ce que les procès-verbaux de l'OPR savent
// déjà (date de réception, avec ou sans réserves, date de levée) s'affiche
// sans être recopié : calculé ici, jamais stocké. Une valeur saisie l'emporte.
// Pur (tests/fin-chantier.test.js).

export const GROUPES_FIN_CHANTIER = [
  {
    titre: 'Réception des travaux',
    champs: [
      { cle: 'reception_date', libelle: 'Date de réception', type: 'date' },
      { cle: 'reception_reserves', libelle: 'Avec ou sans réserves', type: 'reserves' },
      { cle: 'reception_signature_entreprise', libelle: 'Signature du PV par l’entreprise', type: 'date' },
      { cle: 'reception_envoi_pv', libelle: 'Envoi du PV à la signature', type: 'date' },
      { cle: 'reception_retour_pv', libelle: 'Retour du PV signé', type: 'date' },
      { cle: 'reception_diffusion', libelle: 'Diffusion au MOA et aux entreprises', type: 'date' },
    ],
  },
  {
    titre: 'Levée des réserves',
    champs: [
      { cle: 'levee_date', libelle: 'Date de levée', type: 'date' },
      { cle: 'levee_signature_entreprise', libelle: 'Signature du PV par l’entreprise', type: 'date' },
      { cle: 'levee_envoi_pv', libelle: 'Envoi du PV à la signature', type: 'date' },
      { cle: 'levee_retour_pv', libelle: 'Retour du PV signé', type: 'date' },
      { cle: 'levee_diffusion', libelle: 'Diffusion au MOA et aux entreprises', type: 'date' },
    ],
  },
  {
    titre: 'DOE',
    champs: [
      { cle: 'doe_remis_le', libelle: 'Remis le', type: 'date' },
      { cle: 'doe_support', libelle: 'Nombre et support', type: 'texte' },
      { cle: 'doe_diffusion_moa', libelle: 'Diffusion au MOA', type: 'date' },
    ],
  },
]

export const CHAMPS_FIN_CHANTIER = GROUPES_FIN_CHANTIER.flatMap(g => g.champs.map(c => c.cle))

const TYPES_RECEPTION = new Set(['prive_reception', 'public_decision', 'public_propositions'])
// La décision du MOA passe avant les propositions du MOE
const RANG_RECEPTION = { public_decision: 3, prive_reception: 3, public_propositions: 1 }

/**
 * Ce que les PV de l'OPR disent d'un lot : date de réception (date d'effet),
 * avec ou sans réserves, date de la dernière visite de levée qui a son PV.
 */
export function datesDesPv(pvs, visites, lotId) {
  const dateVisite = new Map((visites ?? []).map(v => [v.id, v.date_visite]))
  const duLot = (pvs ?? []).filter(p => p.lot_id === lotId)

  const receptions = duLot
    .filter(p => TYPES_RECEPTION.has(p.type))
    .sort((a, b) => (RANG_RECEPTION[b.type] - RANG_RECEPTION[a.type])
      || String(dateVisite.get(b.visite_id) ?? '').localeCompare(String(dateVisite.get(a.visite_id) ?? '')))
  const reception = receptions[0]
  const champs = reception?.champs ?? {}
  const decision = champs.decision === 'avec_reserves' ? 'avec' : champs.decision === 'sans_reserves' ? 'sans' : null

  const levees = duLot
    .filter(p => p.type === 'levee')
    .map(p => dateVisite.get(p.visite_id))
    .filter(Boolean)
    .sort()

  const resultat = {}
  const dateReception = champs.date_effet || champs.date_reception || (reception ? dateVisite.get(reception.visite_id) : null)
  if (dateReception) resultat.reception_date = dateReception
  if (reception && decision) resultat.reception_reserves = decision
  if (levees.length) resultat.levee_date = levees.at(-1)
  return resultat
}

/**
 * Une ligne par lot : pour chaque champ, la valeur saisie, sinon celle des
 * PV (marquée `deduite`), sinon rien.
 */
export function lignesFinChantier(lots, fiches, pvs, visites) {
  const ficheDe = new Map((fiches ?? []).map(f => [f.lot_id, f]))
  return (lots ?? []).map(lot => {
    const fiche = ficheDe.get(lot.id) ?? null
    const duPv = datesDesPv(pvs, visites, lot.id)
    const valeurs = {}
    for (const cle of CHAMPS_FIN_CHANTIER) {
      const saisie = fiche?.[cle]
      if (saisie !== null && saisie !== undefined && saisie !== '') valeurs[cle] = { valeur: saisie, deduite: false }
      else if (duPv[cle]) valeurs[cle] = { valeur: duPv[cle], deduite: true }
      else valeurs[cle] = { valeur: null, deduite: false }
    }
    return { lot, fiche, valeurs, complet: estComplet(valeurs) }
  })
}

/** Tout est renseigné : réception diffusée, réserves levées (s'il y en avait), DOE diffusé. */
export function estComplet(valeurs) {
  const a = (cle) => !!valeurs[cle]?.valeur
  if (!a('reception_date') || !a('reception_diffusion') || !a('doe_diffusion_moa')) return false
  if (valeurs.reception_reserves?.valeur === 'avec' && !a('levee_diffusion')) return false
  return true
}

/** « 12/03/2027 » */
export function dateCourte(iso) {
  if (!iso) return ''
  const [a, m, j] = String(iso).slice(0, 10).split('-')
  return a && m && j ? `${j}/${m}/${a}` : String(iso)
}
