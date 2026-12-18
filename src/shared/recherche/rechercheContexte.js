// ─── Ce que la barre de recherche doit savoir de l'affaire affichée ─────────
//
// Le bandeau du haut vit hors de la page de l'affaire : celle-ci lui dit sa
// période (étude ou chantier) et les droits du compte, pour griser ce qu'on
// ne peut pas modifier (même principe que `useTitreBandeau`).

import { createContext, useContext, useEffect } from 'react'

export const RechercheContexte = createContext({ affaire: null, definirAffaire: () => {} })

/**
 * @param infos { affaireId, periode, canEdit, peutModifierFiche } ou null
 */
export function useAffairePourRecherche(infos) {
  const { definirAffaire } = useContext(RechercheContexte)
  const actif = !!infos
  const affaireId = infos?.affaireId ?? null
  const periode = infos?.periode ?? null
  const canEdit = infos?.canEdit ?? false
  const peutModifierFiche = infos?.peutModifierFiche ?? false
  useEffect(() => {
    if (!actif) return undefined
    definirAffaire({ affaireId, periode, canEdit, peutModifierFiche })
    return () => definirAffaire(null)
  }, [actif, affaireId, periode, canEdit, peutModifierFiche, definirAffaire])
}
