// ─── PDF du devis d'une ligne du suivi financier : logique pure ─────────────
//
// Un fichier par ligne, dans le stockage privé `devis` (migration 088). Le
// chemin commence par l'affaire (règles de stockage par affaire) et porte
// la ligne : un devis remplacé prend un nouveau nom, l'ancien fichier est
// retiré après coup (sinon un lien signé encore ouvert servirait l'ancien).

export const BUCKET_DEVIS = 'devis'
export const TAILLE_MAX_DEVIS = 25 * 1024 * 1024 // limite du stockage (088)

/** Nom de fichier sans accents ni caractères que le stockage refuse. */
export function nomFichierPropre(nom) {
  const base = String(nom ?? '')
    .replace(/\.pdf$/i, '')
    .replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
  return `${base || 'devis'}.pdf`
}

/** `<affaire>/devis/<ligne>/<horodatage>-<nom>.pdf` */
export function cheminDevis(affaireId, ligneId, nom, maintenant = Date.now()) {
  return `${affaireId}/devis/${ligneId}/${maintenant}-${nomFichierPropre(nom)}`
}

/** Motif de refus d'un fichier choisi, ou null s'il convient. */
export function refusDevis(fichier) {
  if (!fichier) return 'Aucun fichier choisi.'
  const pdf = fichier.type === 'application/pdf' || /\.pdf$/i.test(fichier.name ?? '')
  if (!pdf) return 'Le devis doit être un fichier PDF.'
  if ((fichier.size ?? 0) > TAILLE_MAX_DEVIS) return 'Le PDF dépasse 25 Mo : enregistrez-le en taille réduite.'
  if ((fichier.size ?? 0) === 0) return 'Le fichier est vide.'
  return null
}

/** Base sans la migration 088 : colonne ou stockage absents. */
export function erreurSans088(error) {
  const texte = `${error?.message ?? ''} ${error?.error ?? ''}`
  return (['42703', 'PGRST204'].includes(error?.code) && /devis_/.test(texte))
    || /bucket not found/i.test(texte)
}
