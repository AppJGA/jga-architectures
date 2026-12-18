import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

// ─── Nommer un dossier ou un document ────────────────────────────────────────
//
// Création ou renommage. `verifier(nom)` rend le motif d'un nom refusé (ou
// null), affiché sous le champ. Ne se ferme que par ✕, Annuler, Échap ou
// l'enregistrement (règle de l'agence). Pas de `<form>` imbriqué : le module
// n'en a pas autour.

export function ModaleNom({ titre, libelle, initial = '', bouton = 'Enregistrer', verifier = () => null, onValider, onFermer }) {
  const [nom, setNom] = useState(initial)
  const [erreur, setErreur] = useState(null)
  const [enCours, setEnCours] = useState(false)
  const motif = verifier(nom)

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape' && !enCours) onFermer() }
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  }, [onFermer, enCours])

  const valider = async () => {
    if (motif || enCours) return
    setEnCours(true)
    setErreur(null)
    try {
      await onValider(nom.trim())
      onFermer()
    } catch (err) {
      setErreur(err?.message ?? String(err))
      setEnCours(false)
    }
  }

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(20,18,16,0.45)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 'calc(60px + env(safe-area-inset-top)) 16px 16px' }}>
      <div role="dialog" aria-modal="true" aria-label={titre}
        style={{ width: '100%', maxWidth: 420, background: '#FAF7F2', borderTop: '3px solid var(--affaire-accent, #2A8A4E)', boxShadow: '0 24px 60px -20px rgba(0,0,0,0.5)', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <h3 style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 600, color: '#1F1B17' }}>{titre}</h3>
          <button type="button" onClick={onFermer} disabled={enCours} aria-label="Fermer"
            style={{ width: 40, height: 40, border: 'none', background: 'none', cursor: 'pointer', color: '#5E5854', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={18} />
          </button>
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#5E5854' }}>
          {libelle}
          <input autoFocus value={nom} onChange={(e) => setNom(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); valider() } }}
            style={{ height: 40, padding: '0 10px', fontSize: 14, border: '0.5px solid rgba(0,0,0,0.2)', borderRadius: 2, background: 'white' }} />
        </label>
        {nom.trim() && motif && <p style={{ margin: 0, fontSize: 12, color: '#B8412C' }}>{motif}</p>}
        {erreur && <p role="alert" style={{ margin: 0, fontSize: 12, color: '#B8412C' }}>{erreur}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onFermer} disabled={enCours}
            style={{ minHeight: 40, padding: '0 14px', border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 3, background: 'white', fontSize: 13, cursor: 'pointer' }}>
            Annuler
          </button>
          <button type="button" onClick={valider} disabled={!!motif || enCours}
            style={{ minHeight: 40, padding: '0 16px', border: 'none', borderRadius: 3, background: 'var(--affaire-accent, #2A8A4E)', color: 'white', fontSize: 13, fontWeight: 600, cursor: motif ? 'not-allowed' : 'pointer', opacity: motif || enCours ? 0.5 : 1 }}>
            {enCours ? 'Enregistrement…' : bouton}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
