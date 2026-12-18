import { createContext, useContext } from 'react'

// Partagé par tous les écrans d'un compte rendu, pour ne pas faire descendre
// ces deux valeurs à travers chaque niveau de sections et de remarques.
//
// - lectureSeule : compte rendu émis, ou affaire consultée sans droit de
//   modification. Les actions d'édition sont alors masquées.
// - signalerErreur : affiche l'échec d'un enregistrement dans le bandeau du
//   compte rendu, au lieu de le laisser dans la console.
// - contributeur : intervenant extérieur invité (migrations 050 à 052). Il
//   n'écrit que ses propres remarques ; `utilisateurId` sert à les reconnaître,
//   `profils` à signer celles des intervenants.
export const CrContexte = createContext({
  lectureSeule: false,
  contributeur: false,
  utilisateurId: null,
  profils: [],
  signalerErreur: () => {},
  // Gras, italique, surligné (migration 056) ; sans, seul le gras existe
  miseEnForme: false,
  // Autres destinataires d'une remarque (migration 096)
  plusieursDestinataires: false,
  // Vie du chantier (migration 098)
  vieChantier: false,
})

export function useCr() {
  return useContext(CrContexte)
}
