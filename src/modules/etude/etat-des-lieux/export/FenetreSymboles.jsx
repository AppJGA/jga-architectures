import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Shapes, X } from 'lucide-react'
import { PlancheSymboles } from './PlancheSymboles'

// ─── Fenêtre « Symboles » du module ──────────────────────────────────────────
//
// Le catalogue des symboles consultable d'un geste depuis la barre du module
// (demande de l'agence, 2026-12-18 : il n'était visible qu'au fond de la
// fenêtre d'export). Même planche, en couleurs de famille comme sur le plan.
// Ne se ferme qu'au ✕, à « Fermer » ou par Échap, jamais au clic à côté.
// Portail vers `body` : la couleur de la phase est relue sur une ancre.

const ACCENT = 'var(--affaire-accent, #E8602C)'

export function FenetreSymboles({ onFermer }) {
  const ancre = useRef(null)
  const [accent, setAccent] = useState(null)
  useEffect(() => {
    const valeur = ancre.current && getComputedStyle(ancre.current).getPropertyValue('--affaire-accent').trim()
    if (valeur) setAccent(valeur)
  }, [])
  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [onFermer])

  return (
    <>
      <span ref={ancre} hidden />
      {createPortal(
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(20,18,16,0.38)', zIndex: 400, display: 'flex',
          alignItems: 'center', justifyContent: 'center', padding: 'calc(16px + env(safe-area-inset-top)) 16px 16px',
          ...(accent ? { '--affaire-accent': accent } : {}),
        }}>
          <div role="dialog" aria-modal="true" aria-label="Symboles de l’état des lieux"
            style={{
              background: '#FAF7F2', width: 'min(1000px, 100%)', maxHeight: '92vh', display: 'flex', flexDirection: 'column',
              borderTop: `3px solid ${ACCENT}`, boxShadow: '0 24px 60px -24px rgba(31,27,23,0.55)', boxSizing: 'border-box',
            }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px 10px 20px', background: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)', flexShrink: 0 }}>
              <Shapes size={16} style={{ color: ACCENT }} />
              <h2 style={{ flex: 1, margin: 0, fontSize: 15, fontWeight: 600, color: '#1F1B17' }}>Symboles de l’état des lieux</h2>
              <button type="button" onClick={onFermer} aria-label="Fermer"
                style={{ width: 44, height: 44, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px 20px' }}>
              <PlancheSymboles enCouleur />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

export default FenetreSymboles
