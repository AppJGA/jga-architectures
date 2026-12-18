import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { libelleNumeroLot } from '../lots/numeroLot'
import { couleurDuLot, COULEUR_LOT_DEFAUT } from '../lots/couleursLots'

// ─── « Quel lot ? » ──────────────────────────────────────────────────────────
//
// Un réglage propre à un lot (TVA, marché, entreprise…) demandé par la
// recherche du bandeau : on choisit d'abord le lot, puis sa fenêtre s'ouvre.
// Comme toute fenêtre de l'agence, elle ne se ferme pas au clic à côté : ✕,
// Annuler ou Échap.

export function FenetreChoixLot({ titre, lots, onChoisir, onFermer }) {
  useEffect(() => {
    const clavier = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', clavier)
    return () => window.removeEventListener('keydown', clavier)
  }, [onFermer])

  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 200, backgroundColor: 'rgba(0,0,0,0.3)',
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
      padding: 'calc(env(safe-area-inset-top) + 80px) 16px 16px',
    }}>
      <div role="dialog" aria-modal="true" aria-label={titre} style={{
        width: 'min(440px, 100%)', maxHeight: '70vh', display: 'flex', flexDirection: 'column',
        background: '#FAF7F2', borderTop: '2px solid var(--affaire-accent, #2A8A4E)', borderRadius: 3,
        boxShadow: '0 16px 40px rgba(0,0,0,0.25)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px 10px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>Quel lot ?</p>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#5E5854' }}>{titre}</p>
          </div>
          <button type="button" onClick={onFermer} aria-label="Fermer"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 6, display: 'flex' }}>
            <X size={18} />
          </button>
        </div>
        <div style={{ overflowY: 'auto', padding: '0 12px 8px' }}>
          {lots.length === 0 ? (
            <p style={{ margin: '6px 6px 12px', fontSize: 13, color: '#5E5854' }}>Cette affaire n’a pas encore de lot.</p>
          ) : lots.map((lot) => (
            <button key={lot.id} type="button" onClick={() => onChoisir(lot)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '8px 10px',
                marginBottom: 4, border: '0.5px solid rgba(0,0,0,0.1)', borderRadius: 3, background: 'white',
                cursor: 'pointer', textAlign: 'left', fontSize: 13, color: '#1F1B17',
              }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: couleurDuLot(lot) ?? COULEUR_LOT_DEFAUT }} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{libelleNumeroLot(lot)}</span>
              {lot.raison_sociale && <span style={{ fontSize: 11, color: '#9C9591', flexShrink: 0, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lot.raison_sociale}</span>}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 18px 14px' }}>
          <button type="button" onClick={onFermer}
            style={{ minHeight: 36, padding: '0 14px', border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 3, background: 'white', fontSize: 13, cursor: 'pointer' }}>
            Annuler
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
