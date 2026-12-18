// ─── Vie du chantier : logique pure ──────────────────────────────────────────
//
// Demande de l'agence (2026-12-18, migration 098) : à chaque visite, des
// photos et quelques mots sur l'avancement général du chantier, sans les
// adresser à un lot. Ce suivi photographique est demandé par certains maîtres
// d'ouvrage et sert à remettre le planning à jour.
//
// Une entrée est une ligne `cr_remarques` rangée dans la section
// `vie_chantier` du compte rendu : photos, dictée, hors ligne et verrou du CR
// émis viennent avec. Mais ce n'est pas une remarque : ni destinataire, ni
// statut à suivre, ni échéance, ni numéro, et elle ne passe pas à la visite
// suivante (seules les photos de la visite, à la demande de l'agence). Testé
// dans tests/vie-chantier.test.js.

export const TYPE_VIE_CHANTIER = 'vie_chantier'
export const TITRE_VIE_CHANTIER = 'VIE DU CHANTIER'
// Statut d'information : une entrée ne compte ni « à traiter » ni « en retard »
export const STATUT_VIE_CHANTIER = 'pour_memoire'

export const estVieChantier = (section) => section?.type_section === TYPE_VIE_CHANTIER

export const sectionVieChantier = (sections) => (sections ?? []).find(estVieChantier) ?? null

/** Les sections des remarques seules : ce qui compte, filtre et se suit. */
export const sansVieChantier = (sections) => (sections ?? []).filter((s) => !estVieChantier(s))

/** Entrées de la visite, dans leur ordre de saisie. */
export function entreesVieChantier(sections) {
  const section = Array.isArray(sections) ? sectionVieChantier(sections) : sections
  if (!section) return []
  return [
    ...(section.directRemarques ?? []),
    ...(section.sousSections ?? []).flatMap((ss) => ss.remarques ?? []),
  ]
    .filter((r) => !r.parent_id)
    .sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0))
}

/** La partie est-elle à imprimer et à numéroter ? Seulement avec une entrée. */
export const aDesEntrees = (section) => entreesVieChantier(section).length > 0

/**
 * Champs d'une entrée. Le texte peut manquer (des photos suffisent) ; la
 * zone n'est envoyée que si l'affaire en a, comme pour les remarques (une
 * base sans la migration 047 refuserait la colonne).
 */
export function champsEntree({ texte, zoneId = '', avecZone = false, forme = null }) {
  return {
    description: texteEntree(texte),
    statut: STATUT_VIE_CHANTIER, est_clos: false, date_echeance: null,
    lot_id: null, interlocuteur_id: null,
    ...(forme ?? {}),
    ...(avecZone && { zone_id: zoneId || null }),
  }
}

/**
 * Texte d'une entrée : souvent une liste (« Logement témoin : », puis une
 * ligne par point), donc les retours à la ligne restent ; seules les espaces
 * en trop et les lignes vides répétées partent.
 */
export function texteEntree(texte) {
  return String(texte ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Une entrée doit dire ou montrer quelque chose. */
export const entreePrete = (texte, nbPhotos) => !!String(texte ?? '').trim() || nbPhotos > 0

/**
 * Section de la partie : celle du compte rendu, sinon créée (par la file :
 * une visite sans réseau peut commencer sa Vie du chantier).
 */
export async function assurerSectionVieChantier(ops, sections) {
  const existante = sectionVieChantier(sections)
  if (existante) return existante.id
  return ops.addSection({ numero_romain: 'VI', titre: TITRE_VIE_CHANTIER, type_section: TYPE_VIE_CHANTIER })
}
