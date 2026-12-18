// ─── Ouvrir une fenêtre demandée par la recherche du bandeau ────────────────
//
// La barre de recherche mène à `…?ouvrir=<code>&champ=<repère>`. La page (ou
// le composant) qui tient la fenêtre déclare ce qu'elle sait ouvrir :
//
//   useOuvertureRecherche({ 'export-pdf': () => setExportOuvert(true) }, { pret: !loading })
//
// Clés toujours entre guillemets : tests/recherche-app.test.js vérifie ainsi
// que chaque code du catalogue est traité quelque part. Un gestionnaire peut
// rendre une autre adresse (URLSearchParams) pour enchaîner : la liste des
// visites ouvre la visite en cours, qui ouvre ensuite sa page. Sinon,
// `ouvrir` et `champ` sont retirés (un rechargement ne rouvre rien) et le
// champ visé est mis en évidence.

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { sansDemande } from './rechercheLogique'

const DUREE_HALO_MS = 2400
const ATTENTE_MAX_MS = 5000

/**
 * Fait défiler jusqu'au repère `data-recherche`, y place le curseur et le
 * cerne un instant. La fenêtre peut s'ouvrir après un chargement : on
 * réessaie quelques secondes.
 */
export function mettreEnEvidence(repere) {
  if (!repere || typeof document === 'undefined') return
  const debut = Date.now()
  const essayer = () => {
    const el = document.querySelector(`[data-recherche="${CSS.escape(repere)}"]`)
    if (!el) {
      if (Date.now() - debut < ATTENTE_MAX_MS) setTimeout(essayer, 120)
      return
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const saisie = el.matches('input, select, textarea')
      ? el
      : el.querySelector('input:not([type="hidden"]):not([type="file"]), select, textarea')
    saisie?.focus({ preventScroll: true })
    el.classList.remove('jga-recherche-halo')
    void el.offsetWidth // relance l'animation si le même champ est redemandé
    el.classList.add('jga-recherche-halo')
    setTimeout(() => el.classList.remove('jga-recherche-halo'), DUREE_HALO_MS)
  }
  // Laisse la fenêtre se monter avant de chercher
  setTimeout(essayer, 80)
}

/**
 * @param gestionnaires { [code]: ({ champ, params }) => URLSearchParams | void }
 * @param options.pret faux tant que les données nécessaires ne sont pas lues
 */
export function useOuvertureRecherche(gestionnaires, { pret = true } = {}) {
  const [params, setParams] = useSearchParams()
  const code = params.get('ouvrir')
  const actuels = useRef(gestionnaires)
  useEffect(() => { actuels.current = gestionnaires })
  // Une demande n'est traitée qu'une fois, même si l'effet repasse
  const traitee = useRef(null)

  useEffect(() => {
    // Demande traitée et retirée : la même pourra être refaite plus tard
    if (!code) { traitee.current = null; return }
    if (!pret) return
    const gestionnaire = actuels.current?.[code]
    if (!gestionnaire) return
    const cle = params.toString()
    if (traitee.current === cle) return
    traitee.current = cle
    const champ = params.get('champ')
    const suite = sansDemande(params)
    const autre = gestionnaire({ champ, params: suite })
    if (autre instanceof URLSearchParams) {
      setParams(autre, { replace: true })
      return
    }
    setParams(suite, { replace: true })
    if (champ) mettreEnEvidence(champ)
  }, [code, pret, params, setParams])
}
