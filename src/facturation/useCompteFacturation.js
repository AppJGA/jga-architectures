import { useEffect, useState } from 'react'
import { useAuth } from '../core/auth/useAuth'
import { chargerCompteur } from './facturationDonnees'
import { echeancesFacturation, compteAFacturer } from './facturationLogique'
import { aujourdhuiLocal } from '../gestion/manifest'

// Nombre de facturations à lancer, pour la cloche du bandeau et la bulle
// d'accueil. Relu à l'ouverture, au retour sur l'app, toutes les 10 minutes
// et quand le module enregistre (`EVENEMENT_FACTURATION`). null : inconnu
// (pas d'accès, hors ligne, migration 091 absente) — rien ne s'affiche.

export const EVENEMENT_FACTURATION = 'jga-facturation-maj'

export function signalerFacturation() {
  window.dispatchEvent(new Event(EVENEMENT_FACTURATION))
}

export function useCompteFacturation() {
  const { accesFacturation } = useAuth()
  const [compte, setCompte] = useState(null)

  useEffect(() => {
    if (accesFacturation !== true) return
    let abandon = false
    const relire = () => {
      if (!navigator.onLine) return
      chargerCompteur().then((d) => {
        if (abandon) return
        setCompte(d ? compteAFacturer(echeancesFacturation(d), aujourdhuiLocal()) : null)
      }).catch(() => {})
    }
    relire()
    const visible = () => { if (document.visibilityState === 'visible') relire() }
    const minuterie = setInterval(relire, 10 * 60 * 1000)
    window.addEventListener(EVENEMENT_FACTURATION, relire)
    document.addEventListener('visibilitychange', visible)
    return () => {
      abandon = true
      clearInterval(minuterie)
      window.removeEventListener(EVENEMENT_FACTURATION, relire)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [accesFacturation])

  return accesFacturation === true ? compte : null
}
