import { useCallback, useEffect, useRef, useState } from 'react'

// ─── Glisser un document ou un plan sur un dossier ───────────────────────────
//
// Événements pointeur, comme le reste de l'app : à la souris, le geste part
// après 6 px ; au doigt, après un appui long (400 ms) sans bouger — sinon la
// liste défile comme d'habitude. Pendant le geste, `touchmove` est bloqué
// (écouteur non passif posé d'avance : Safari décide du défilement au premier
// mouvement). La cible est l'élément sous le doigt qui porte
// `data-cible-dossier` ('' = la racine). `pointercancel` ou Échap = rien.
// Le clic qui suit un dépôt est avalé (sinon le document s'ouvrirait).

const SEUIL_SOURIS = 6
const SEUIL_DOIGT = 10
const APPUI_LONG_MS = 400

/** Valeur de `data-cible-dossier` d'une cible (null = la racine). */
export const cleCible = (cible) => cible ?? ''
const cibleDeCle = (cle) => (cle === '' ? null : cle)

/**
 * @param actif     faux en lecture seule : aucun geste
 * @param verifier  (element, cible) → { ok, motif }
 * @param onDeposer (element, cible) → promesse ; appelé seulement si ok
 * @param onRefus   (motif) → message à l'écran
 */
export function useGlisserDocuments({ actif, verifier, onDeposer, onRefus }) {
  const geste = useRef(null) // { element, x0, y0, id, souris, minuterie, actif, cle }
  const [glisse, setGlisse] = useState(null) // { element, x, y, cle, ok, motif }
  const rappels = useRef({ verifier, onDeposer, onRefus })
  useEffect(() => { rappels.current = { verifier, onDeposer, onRefus } })

  const arreter = useCallback(() => {
    if (geste.current?.minuterie) clearTimeout(geste.current.minuterie)
    geste.current = null
    setGlisse(null)
  }, [])

  const suivre = useCallback((x, y) => {
    const g = geste.current
    const sous = document.elementFromPoint(x, y)?.closest?.('[data-cible-dossier]')
    const cle = sous ? sous.getAttribute('data-cible-dossier') : undefined
    g.cle = cle
    const verdict = cle === undefined ? null : rappels.current.verifier(g.element, cibleDeCle(cle))
    setGlisse({ element: g.element, x, y, cle, ok: !!verdict?.ok && !verdict.inchange, motif: verdict?.ok ? null : verdict?.motif ?? null })
  }, [])

  const activer = useCallback((x, y) => {
    const g = geste.current
    if (!g) return
    g.actif = true
    navigator.vibrate?.(10)
    suivre(x, y)
  }, [suivre])

  useEffect(() => {
    if (!actif) return undefined
    const bouge = (e) => {
      const g = geste.current
      if (!g || e.pointerId !== g.id) return
      const d = Math.hypot(e.clientX - g.x0, e.clientY - g.y0)
      if (!g.actif) {
        if (g.souris && d > SEUIL_SOURIS) activer(e.clientX, e.clientY)
        else if (!g.souris && d > SEUIL_DOIGT) arreter() // la liste défile
        return
      }
      suivre(e.clientX, e.clientY)
    }
    const lache = (e) => {
      const g = geste.current
      if (!g || e.pointerId !== g.id) return
      if (!g.actif) { arreter(); return }
      const { element, cle } = g
      arreter()
      // Le clic qui suit le lâcher ne doit rien ouvrir
      const avaler = (ev) => { ev.stopPropagation(); ev.preventDefault() }
      window.addEventListener('click', avaler, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', avaler, { capture: true }), 0)
      if (cle === undefined) return
      const cible = cibleDeCle(cle)
      const verdict = rappels.current.verifier(element, cible)
      if (!verdict?.ok) { rappels.current.onRefus?.(verdict?.motif); return }
      if (verdict.inchange) return
      rappels.current.onDeposer(element, cible)
    }
    const annule = (e) => { if (geste.current && e.pointerId === geste.current.id) arreter() }
    const bloqueDefilement = (e) => { if (geste.current?.actif) e.preventDefault() }
    const echap = (e) => { if (e.key === 'Escape' && geste.current) arreter() }
    window.addEventListener('pointermove', bouge)
    window.addEventListener('pointerup', lache)
    window.addEventListener('pointercancel', annule)
    window.addEventListener('touchmove', bloqueDefilement, { passive: false })
    window.addEventListener('keydown', echap)
    return () => {
      window.removeEventListener('pointermove', bouge)
      window.removeEventListener('pointerup', lache)
      window.removeEventListener('pointercancel', annule)
      window.removeEventListener('touchmove', bloqueDefilement)
      window.removeEventListener('keydown', echap)
    }
  }, [actif, activer, arreter, suivre])

  /** Props à poser sur ce qui se glisse. */
  const poignee = useCallback((element) => {
    if (!actif) return {}
    return {
      onPointerDown: (e) => {
        if (e.button > 0 || geste.current) return
        if (e.target.closest?.('input, textarea, select, [data-sans-glisser]')) return
        const souris = e.pointerType === 'mouse'
        geste.current = { element, x0: e.clientX, y0: e.clientY, id: e.pointerId, souris, actif: false, cle: undefined }
        if (!souris) {
          const { clientX, clientY } = e
          geste.current.minuterie = setTimeout(() => activer(clientX, clientY), APPUI_LONG_MS)
        }
      },
      // L'appui long ne doit ouvrir ni le menu de l'image ni la sélection
      onContextMenu: (e) => { if (geste.current) e.preventDefault() },
      onDragStart: (e) => e.preventDefault(),
      style: { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' },
    }
  }, [actif, activer])

  return { glisse, poignee }
}
