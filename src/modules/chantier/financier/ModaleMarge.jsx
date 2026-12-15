import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Landmark } from 'lucide-react'
import { MARGE_DEFAUT, MENTION_PREFECTURE, libelleMarge, lireMargeSaisie } from './margeLogique'

// ─── Marge admissible des plus-values ───────────────────────────────────────
//
// Réglée pour toute l'affaire (migration 090). Vide = pas de limite, pour un
// marché privé. Comme toute fenêtre de l'app, elle ne se ferme qu'à ✕,
// Annuler, Échap ou à l'enregistrement — jamais au clic à côté.

const VERT = '#2A8A4E'

export function ModaleMarge({ marge, lotsAuDela = [], onEnregistrer, onFermer }) {
  const [saisie, setSaisie] = useState(marge == null ? '' : String(marge).replace('.', ','))
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)
  const champ = useRef(null)
  const lu = lireMargeSaisie(saisie)

  useEffect(() => { champ.current?.focus(); champ.current?.select() }, [])
  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape' && !enCours) onFermer() }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [onFermer, enCours])

  const enregistrer = async () => {
    if (lu.erreur || enCours) return
    setEnCours(true)
    setErreur(null)
    const { error } = await onEnregistrer(lu.valeur)
    setEnCours(false)
    if (error) setErreur(error.message ?? String(error))
    else onFermer()
  }

  const bouton = (actif) => ({
    padding: '5px 10px', borderRadius: 2, fontSize: 12, cursor: 'pointer', minHeight: 0,
    border: `0.5px solid ${actif ? VERT : 'rgba(0,0,0,0.15)'}`,
    background: actif ? 'rgba(42,138,78,0.08)' : 'white', color: actif ? VERT : '#5E5854',
  })

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,18,16,0.38)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Marge admissible des plus-values"
        style={{
          background: 'white', padding: '22px 26px', maxWidth: 480, width: '100%', position: 'relative',
          border: '0.5px solid rgba(0,0,0,0.08)', borderTop: `3px solid ${VERT}`,
          boxShadow: '0 24px 60px -24px rgba(31,27,23,0.55)',
        }}>
        <button type="button" onClick={onFermer} aria-label="Fermer" disabled={enCours}
          style={{ position: 'absolute', top: 10, right: 12, background: 'none', border: 'none', fontSize: 18, color: '#9C9591', cursor: 'pointer', minHeight: 0 }}>
          ✕
        </button>
        <p style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17', marginBottom: 8 }}>Marge admissible des plus-values</p>
        <p style={{ fontSize: 13, color: '#5E5854', lineHeight: 1.55, margin: 0 }}>
          Part du marché de chaque entreprise que ses travaux supplémentaires peuvent atteindre.
          Au-delà, le pourcentage du lot passe en orange avec la mention
          « {MENTION_PREFECTURE} », à l’écran et dans le PDF.
        </p>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16 }}>
          <input ref={champ} type="text" inputMode="decimal" value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') enregistrer() }}
            placeholder="Aucune limite"
            style={{ width: 110, padding: '7px 10px', fontSize: 14, border: `0.5px solid ${lu.erreur ? '#B8412C' : 'rgba(0,0,0,0.2)'}`, borderRadius: 2, textAlign: 'right' }} />
          <span style={{ fontSize: 14, color: '#5E5854' }}>%</span>
          <span style={{ flex: 1 }} />
          <button type="button" style={bouton(lu.valeur === MARGE_DEFAUT)} onClick={() => setSaisie(String(MARGE_DEFAUT))}>
            Marché public · {MARGE_DEFAUT} %
          </button>
          <button type="button" style={bouton(saisie.trim() === '')} onClick={() => setSaisie('')}>
            Aucune limite
          </button>
        </div>
        {lu.erreur && <p style={{ fontSize: 12, color: '#B8412C', margin: '6px 0 0' }}>{lu.erreur}</p>}

        {lotsAuDela.length > 0 && (
          <div style={{ marginTop: 14, padding: '8px 10px', background: '#FFF4EC', border: '0.5px solid rgba(232,96,44,0.35)', fontSize: 12, color: '#9A3412' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 500 }}>
              <Landmark size={13} /> Au-delà de {libelleMarge(marge)} aujourd’hui :
            </span>{' '}
            {lotsAuDela.map(l => l.libelle).join(', ')}
          </div>
        )}

        {erreur && <p style={{ fontSize: 12, color: '#B8412C', margin: '12px 0 0' }}>Non enregistré : {erreur}</p>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button type="button" onClick={onFermer} disabled={enCours}
            style={{ padding: '8px 16px', borderRadius: 2, border: '0.5px solid rgba(0,0,0,0.15)', background: 'transparent', fontSize: 13, cursor: 'pointer', color: '#374151' }}>
            Annuler
          </button>
          <button type="button" onClick={enregistrer} disabled={enCours || !!lu.erreur}
            style={{ padding: '8px 16px', borderRadius: 2, border: 'none', background: VERT, color: 'white', fontSize: 13, fontWeight: 500, cursor: enCours || lu.erreur ? 'default' : 'pointer', opacity: enCours || lu.erreur ? 0.6 : 1 }}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
