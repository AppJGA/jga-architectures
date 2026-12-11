import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Download, ExternalLink, RefreshCw, Trash2, FileText } from 'lucide-react'
import { ModaleConfirmation } from '../../../shared/components/ModaleConfirmation'
import { refusDevis } from './devisLogique'

// ─── Aperçu du devis d'une ligne ─────────────────────────────────────────────
//
// Demande de l'agence : consulter le PDF du devis sans quitter le suivi
// financier. Les pages sont rendues en images par pdf.js (comme l'aperçu des
// comptes rendus) : un PDF dans un cadre ne montre que sa première page sur
// l'iPad. Chaque page s'affiche dès qu'elle est prête. La fenêtre ne se ferme
// que par ✕ ou Échap (règle de l'agence).

const LARGEUR_MAX = 1600

export function VisionneuseDevis({ ligne, lire, onFermer, onRemplacer, onRetirer }) {
  const [pages, setPages] = useState([])
  const [total, setTotal] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [pdf, setPdf] = useState(null)
  const [confirmerRetrait, setConfirmerRetrait] = useState(false)
  const [envoi, setEnvoi] = useState(false)
  const [erreurAction, setErreurAction] = useState(null)
  const choix = useRef(null)
  const corps = useRef(null)
  // `lire` change à chaque rendu du module : seul le chemin relance la lecture
  const lireCourant = useRef(lire)
  useEffect(() => { lireCourant.current = lire })

  // Un devis remplacé change de chemin : la fenêtre est recréée (`key` posée
  // par le module), la lecture repart de zéro
  const chemin = ligne.devis_chemin
  useEffect(() => {
    let abandon = false
    const rendues = []
    ;(async () => {
      try {
        const blob = await lireCourant.current(chemin)
        if (abandon) return
        setPdf(blob)
        const { pagesEnImages } = await import('../comptes-rendus/apercuPdfRendu')
        const largeurEcran = Math.min(LARGEUR_MAX, Math.round((corps.current?.clientWidth ?? 1000) * (window.devicePixelRatio || 1)))
        await pagesEnImages(blob, largeurEcran, {
          abandonne: () => abandon,
          surPage: (page, i, n) => {
            rendues.push(page)
            if (abandon) return
            setTotal(n)
            // Rangée à son numéro : une lecture relancée ne double aucune page
            setPages((avant) => { const suite = avant.slice(0, n); suite[i - 1] = page; return suite })
          },
        })
      } catch (err) {
        if (!abandon) setErreur(err?.message ?? String(err))
      }
    })()
    return () => {
      abandon = true
      for (const p of rendues) URL.revokeObjectURL(p.url)
    }
  }, [chemin])

  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape' && !confirmerRetrait) onFermer() }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [onFermer, confirmerRetrait])

  const nomFichier = ligne.devis_nom || 'devis.pdf'

  const telecharger = () => {
    if (!pdf) return
    const url = URL.createObjectURL(pdf)
    const a = document.createElement('a')
    a.href = url
    a.download = nomFichier
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  // Dans un onglet, le lecteur du navigateur : zoom, recherche, impression
  const ouvrirOnglet = () => {
    if (!pdf) return
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }))
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  const remplacer = async (fichier) => {
    const refus = refusDevis(fichier)
    if (refus) { setErreurAction(refus); return }
    setErreurAction(null)
    setEnvoi(true)
    const { error } = await onRemplacer(fichier)
    setEnvoi(false)
    if (error) setErreurAction(error.message ?? 'Le devis n’a pas pu être remplacé.')
  }

  const bouton = {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 2,
    border: '0.5px solid rgba(255,255,255,0.35)', background: 'transparent', color: 'white',
    fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Devis — ${ligne.intitule ?? ''}`}
      style={{ position: 'fixed', inset: 0, zIndex: 300, display: 'flex', flexDirection: 'column', background: '#1F1B17', paddingTop: 'env(safe-area-inset-top)' }}>
      {/* Bandeau */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', color: 'white', flexShrink: 0, flexWrap: 'wrap' }}>
        <FileText size={18} style={{ flexShrink: 0, opacity: 0.8 }} />
        <div style={{ flex: 1, minWidth: 180 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Devis — {ligne.intitule}
          </p>
          <p style={{ margin: 0, fontSize: 11, opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {nomFichier}{total ? ` · ${total} page${total > 1 ? 's' : ''}` : ''}
          </p>
        </div>
        <button type="button" onClick={telecharger} disabled={!pdf} style={{ ...bouton, opacity: pdf ? 1 : 0.5 }}>
          <Download size={13} /> Télécharger
        </button>
        <button type="button" onClick={ouvrirOnglet} disabled={!pdf} style={{ ...bouton, opacity: pdf ? 1 : 0.5 }}
          title="Ouvrir dans le lecteur du navigateur (zoom, impression)">
          <ExternalLink size={13} /> Ouvrir dans un onglet
        </button>
        {onRemplacer && (
          <>
            <input ref={choix} type="file" accept="application/pdf,.pdf" style={{ display: 'none' }}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) remplacer(f) }} />
            <button type="button" onClick={() => choix.current?.click()} disabled={envoi} style={bouton}>
              <RefreshCw size={13} /> {envoi ? 'Envoi…' : 'Remplacer'}
            </button>
          </>
        )}
        {onRetirer && (
          <button type="button" onClick={() => setConfirmerRetrait(true)} style={{ ...bouton, borderColor: 'rgba(255,160,140,0.6)', color: '#FFB4A2' }}>
            <Trash2 size={13} /> Retirer
          </button>
        )}
        <button type="button" onClick={onFermer} aria-label="Fermer" title="Fermer (Échap)"
          style={{ ...bouton, border: 'none', padding: 6 }}>
          <X size={20} />
        </button>
      </div>
      {erreurAction && (
        <p role="alert" style={{ margin: 0, padding: '8px 16px', fontSize: 12, color: '#FFB4A2' }}>{erreurAction}</p>
      )}

      {/* Pages */}
      <div ref={corps} style={{ flex: 1, overflowY: 'auto', padding: '8px 16px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        {erreur ? (
          <p style={{ color: '#FFB4A2', fontSize: 13, marginTop: 40 }}>Le devis n’a pas pu être ouvert : {erreur}</p>
        ) : (
          <>
            {pages.map((p, i) => (
              <img key={p.url} src={p.url} alt={`Page ${i + 1}`}
                style={{ width: '100%', maxWidth: 1000, height: 'auto', background: 'white', boxShadow: '0 8px 30px rgba(0,0,0,0.35)' }} />
            ))}
            {(total == null || pages.length < total) && (
              <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: pages.length ? 0 : 40 }}>
                {pages.length ? `Page ${pages.length + 1}…` : 'Ouverture du devis…'}
              </p>
            )}
          </>
        )}
      </div>

      {confirmerRetrait && (
        <ModaleConfirmation
          titre="Retirer le devis ?"
          texte={`Le PDF « ${nomFichier} » sera supprimé de cette ligne. La ligne elle-même et ses montants ne changent pas.`}
          libelle="Retirer le devis"
          danger
          onAnnuler={() => setConfirmerRetrait(false)}
          onConfirmer={async () => {
            const { error } = await onRetirer()
            setConfirmerRetrait(false)
            if (error) setErreurAction(error.message ?? 'Le devis n’a pas pu être retiré.')
            else onFermer()
          }}
        />
      )}
    </div>,
    document.body,
  )
}
