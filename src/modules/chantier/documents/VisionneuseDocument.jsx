import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Download, ExternalLink } from 'lucide-react'
import { genreDocument } from './documentsLogique'
import { formatOctets } from '../comptes-rendus/photosLogique'

// ─── Un document en plein écran ──────────────────────────────────────────────
//
// Commun au module « Documents » et au mode Visite. Une image s'affiche telle
// quelle ; un PDF page par page, rendu en images par pdf.js (un cadre ne
// montre que la première page sur l'iPad) ; les autres formats (Word, Excel…)
// ne se lisent pas ici : Télécharger, ou Ouvrir dans un onglet (Safari les
// présente). Le fichier vient de la copie de l'appareil s'il y est (`lire`),
// donc aussi sans réseau. Fermé par ✕ ou Échap, jamais par un geste à côté.
// Portail vers `body`, bande sombre de la barre d'état de l'iPad.

const LARGEUR_MAX = 1800

const bouton = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 44, minHeight: 44, padding: '0 10px', border: 'none', background: 'none', color: '#F5F1E9', fontSize: 13, cursor: 'pointer' }

export function VisionneuseDocument({ document: doc, lire, onFermer }) {
  const genre = genreDocument(doc)
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState(null)
  const [pages, setPages] = useState([])
  const [total, setTotal] = useState(null)
  const [erreur, setErreur] = useState(null)
  const corps = useRef(null)
  const lireCourant = useRef(lire)
  useEffect(() => { lireCourant.current = lire })

  useEffect(() => {
    let abandon = false
    let adresse = null
    const rendues = []
    ;(async () => {
      try {
        const fichier = await lireCourant.current(doc.chemin)
        if (abandon) return
        setBlob(fichier)
        if (genre === 'image') {
          adresse = URL.createObjectURL(fichier)
          setUrl(adresse)
        } else if (genre === 'pdf') {
          const { pagesEnImages } = await import('../comptes-rendus/apercuPdfRendu')
          const largeur = Math.min(LARGEUR_MAX, Math.round((corps.current?.clientWidth ?? 1000) * (window.devicePixelRatio || 1)))
          await pagesEnImages(fichier, largeur, {
            abandonne: () => abandon,
            surPage: (page, i, n) => {
              rendues.push(page)
              if (abandon) return
              setTotal(n)
              setPages((avant) => { const suite = avant.slice(0, n); suite[i - 1] = page; return suite })
            },
          })
        }
      } catch (err) {
        if (!abandon) setErreur(navigator.onLine === false
          ? 'Ce document n’a pas été gardé sur cet appareil : il se lira avec du réseau.'
          : (err?.message ?? String(err)))
      }
    })()
    return () => {
      abandon = true
      if (adresse) URL.revokeObjectURL(adresse)
      for (const p of rendues) URL.revokeObjectURL(p.url)
    }
  }, [doc.chemin, genre])

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  }, [onFermer])

  const versFichier = (telecharger) => {
    if (!blob) return
    const adresse = URL.createObjectURL(blob)
    if (telecharger) {
      const a = window.document.createElement('a')
      a.href = adresse
      a.download = doc.nom_fichier || doc.nom
      a.click()
    } else {
      window.open(adresse, '_blank', 'noopener')
    }
    setTimeout(() => URL.revokeObjectURL(adresse), 60_000)
  }

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={doc.nom}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: '#3A3632', display: 'flex', flexDirection: 'column' }}>
      <div style={{ height: 'env(safe-area-inset-top)', background: '#1F1B17', flexShrink: 0 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px 4px 16px', background: '#1F1B17', color: '#F5F1E9', flexShrink: 0 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.nom}</p>
          <p style={{ margin: 0, fontSize: 11, color: 'rgba(245,241,233,0.65)' }}>
            {doc.nom_fichier} · {formatOctets(doc.taille)}{total ? ` · ${total} page${total > 1 ? 's' : ''}` : ''}
          </p>
        </div>
        <button type="button" onClick={() => versFichier(false)} disabled={!blob} style={{ ...bouton, opacity: blob ? 1 : 0.4 }} title="Ouvrir dans un onglet">
          <ExternalLink size={17} />Ouvrir
        </button>
        <button type="button" onClick={() => versFichier(true)} disabled={!blob} style={{ ...bouton, opacity: blob ? 1 : 0.4 }} title="Télécharger">
          <Download size={17} /><span>Télécharger</span>
        </button>
        <button type="button" onClick={onFermer} aria-label="Fermer le document" title="Fermer (Échap)" style={bouton}>
          <X size={20} />
        </button>
      </div>
      <div ref={corps} style={{ flex: 1, minHeight: 0, overflow: 'auto', WebkitOverflowScrolling: 'touch', padding: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        {erreur && <p role="alert" style={{ margin: 'auto', maxWidth: 420, textAlign: 'center', fontSize: 14, color: '#F5F1E9' }}>{erreur}</p>}
        {!erreur && !blob && <p style={{ margin: 'auto', fontSize: 13, color: 'rgba(245,241,233,0.75)' }}>Chargement…</p>}
        {!erreur && genre === 'image' && url && (
          <img src={url} alt={doc.nom} style={{ maxWidth: '100%', height: 'auto', background: 'white', boxShadow: '0 8px 24px -12px rgba(0,0,0,0.6)' }} />
        )}
        {!erreur && genre === 'pdf' && pages.map((p, i) => p && (
          <img key={i} src={p.url} alt={`Page ${i + 1}`} style={{ width: '100%', maxWidth: 1100, height: 'auto', background: 'white', boxShadow: '0 8px 24px -12px rgba(0,0,0,0.6)' }} />
        ))}
        {!erreur && genre === 'pdf' && blob && total && pages.filter(Boolean).length < total && (
          <p style={{ fontSize: 12, color: 'rgba(245,241,233,0.75)' }}>Pages suivantes en préparation…</p>
        )}
        {!erreur && blob && !['image', 'pdf'].includes(genre) && (
          <div style={{ margin: 'auto', maxWidth: 440, textAlign: 'center', color: '#F5F1E9', display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center' }}>
            <p style={{ margin: 0, fontSize: 14 }}>Ce format ne se lit pas dans l’application.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" onClick={() => versFichier(false)} style={{ ...bouton, background: 'var(--affaire-accent, #2A8A4E)', borderRadius: 3, padding: '0 16px', fontWeight: 600 }}>
                <ExternalLink size={16} /> Ouvrir
              </button>
              <button type="button" onClick={() => versFichier(true)} style={{ ...bouton, border: '0.5px solid rgba(245,241,233,0.5)', borderRadius: 3, padding: '0 16px' }}>
                <Download size={16} /> Télécharger
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    window.document.body,
  )
}
