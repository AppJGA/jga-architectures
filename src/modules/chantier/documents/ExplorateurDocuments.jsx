import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Folder, FolderLock, FolderPlus, ChevronRight, Pencil, Trash2, MoveRight, Download,
  FileText, FileImage, FileSpreadsheet, File, Check,
} from 'lucide-react'
import { IconePlans } from '../../../shared/icones/IconesAffaire'
import { CartePlan } from '../comptes-rendus/PlansVue'
import { versionCourante } from '../comptes-rendus/plansLogique'
import { formatOctets } from '../comptes-rendus/photosLogique'
import {
  DOSSIER_PLANS, contenuDossier, effectifs, filAriane, destinations, genreDocument, estCotePlans,
} from './documentsLogique'
import { useGlisserDocuments, cleCible } from './useGlisserDocuments'

// ─── Explorateur des documents ───────────────────────────────────────────────
//
// Commun au module « Documents » (gestion) et au mode Visite (consultation,
// `gestion` absent). Le dossier ouvert est décidé par l'appelant (`ouvert`).
// À la racine : le dossier « Plans » (cadenas : ni renommé ni supprimé), puis
// les dossiers libres, puis les documents hors dossier. Dans « Plans » : ses
// sous-dossiers et ses plans. Tout ce qui porte `data-cible-dossier` (tuiles
// de dossier, fil d'Ariane) reçoit un document glissé.

const ICONES = { pdf: FileText, image: FileImage, tableur: FileSpreadsheet, texte: FileText, autre: File }
const LIBELLES = { pdf: 'PDF', image: 'Image', tableur: 'Tableur', texte: 'Texte' }

const fmtJour = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '')

const petitBouton = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 32, minHeight: 32, padding: 0, border: 'none', background: 'none', cursor: 'pointer', color: '#9C9591', borderRadius: 2 }

// Contour d'une cible survolée pendant un glisser : vert si le dépôt est
// permis, rouge sinon
function contourCible(glisse, id) {
  if (!glisse || glisse.cle !== cleCible(id)) return {}
  return glisse.ok
    ? { outline: '2px solid var(--affaire-accent, #2A8A4E)', outlineOffset: 2, background: 'var(--affaire-accent-clair, #EAF4EE)' }
    : { outline: '2px dashed #B8412C', outlineOffset: 2 }
}

/** Menu « Déplacer vers… » (se ferme au clic à côté : c'est un menu). */
function MenuDeplacer({ element, dossiers, onDeplacer }) {
  const [ouvert, setOuvert] = useState(false)
  const zone = useRef(null)
  useEffect(() => {
    if (!ouvert) return undefined
    const dehors = (e) => { if (!zone.current?.contains(e.target)) setOuvert(false) }
    const echap = (e) => { if (e.key === 'Escape') setOuvert(false) }
    window.addEventListener('pointerdown', dehors)
    window.addEventListener('keydown', echap)
    return () => { window.removeEventListener('pointerdown', dehors); window.removeEventListener('keydown', echap) }
  }, [ouvert])
  const liste = destinations(element, dossiers)
  return (
    <span ref={zone} style={{ position: 'relative' }} data-sans-glisser>
      <button type="button" onClick={() => setOuvert((o) => !o)} title="Déplacer vers…" aria-haspopup="menu" aria-expanded={ouvert} style={petitBouton}>
        <MoveRight size={14} />
      </button>
      {ouvert && (
        <div role="menu" style={{ position: 'absolute', right: 0, top: '100%', zIndex: 30, minWidth: 220, maxHeight: 280, overflowY: 'auto', background: 'white', border: '0.5px solid rgba(0,0,0,0.15)', boxShadow: '0 12px 28px -14px rgba(0,0,0,0.45)', padding: 4 }}>
          <p style={{ margin: 0, padding: '6px 10px', fontSize: 11, color: '#9C9591' }}>Déplacer vers…</p>
          {liste.length <= 1 && <p style={{ margin: 0, padding: '6px 10px', fontSize: 12, color: '#5E5854' }}>Créez d’abord un dossier.</p>}
          {liste.map((d) => (
            <button key={d.cible ?? 'racine'} type="button" role="menuitem" disabled={d.actuel}
              onClick={() => { setOuvert(false); onDeplacer(element, d.cible) }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 40, padding: '0 10px', border: 'none', background: 'none', textAlign: 'left', fontSize: 13, color: d.actuel ? '#9C9591' : '#1F1B17', cursor: d.actuel ? 'default' : 'pointer' }}>
              {d.actuel ? <Check size={14} /> : <Folder size={14} color="#9C9591" />} {d.nom}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}

function TuileDossier({ id, nom, nombre, verrou = false, glisse, onOuvrir, actions = null }) {
  const Icone = verrou ? FolderLock : Folder
  return (
    <div data-cible-dossier={cleCible(id)}
      style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 6, background: 'white', border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 3, transition: 'outline-color 120ms', ...contourCible(glisse, id) }}>
      <button type="button" onClick={onOuvrir}
        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '8px 4px 8px 12px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left' }}>
        <Icone size={24} color={verrou ? 'var(--affaire-accent, #2A8A4E)' : '#9C9591'} strokeWidth={1.5} style={{ flexShrink: 0 }} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: '#1F1B17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nom}</span>
          <span style={{ display: 'block', fontSize: 11, color: '#9C9591' }}>
            {verrou ? `${nombre} plan${nombre > 1 ? 's' : ''} · annotables` : `${nombre} élément${nombre > 1 ? 's' : ''}`}
          </span>
        </span>
      </button>
      {actions && <span style={{ display: 'flex', paddingRight: 4 }}>{actions}</span>}
    </div>
  )
}

function CarteDocument({ document: doc, dossiers, gestion, poignee, glisse, onOuvrir }) {
  const genre = genreDocument(doc)
  const Icone = ICONES[genre]
  const enCours = glisse?.element?.id === doc.id
  const p = poignee({ sorte: 'document', id: doc.id, dossier_id: doc.dossier_id ?? null, nom: doc.nom })
  return (
    <div {...p} style={{ ...p.style, display: 'flex', flexDirection: 'column', background: 'white', border: '0.5px solid rgba(0,0,0,0.1)', borderRadius: 3, opacity: enCours ? 0.4 : 1 }}>
      <button type="button" onClick={onOuvrir}
        style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-start', gap: 10, minHeight: 56, padding: '10px 12px', border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left' }}>
        <Icone size={24} color={genre === 'pdf' ? '#B8412C' : genre === 'tableur' ? '#2A8A4E' : genre === 'image' ? '#2F6F73' : '#5E5854'} strokeWidth={1.5} style={{ flexShrink: 0, marginTop: 2 }} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13, fontWeight: 500, color: '#1F1B17', overflowWrap: 'anywhere' }}>{doc.nom}</span>
          <span style={{ display: 'block', fontSize: 11, color: '#9C9591' }}>
            {LIBELLES[genre] ?? (doc.nom_fichier?.split('.').pop()?.toUpperCase() || 'Fichier')} · {formatOctets(doc.taille)} · {fmtJour(doc.created_at)}
          </span>
        </span>
      </button>
      {gestion && (
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2, padding: '0 6px 4px' }} data-sans-glisser>
          <MenuDeplacer element={{ sorte: 'document', id: doc.id, dossier_id: doc.dossier_id ?? null }} dossiers={dossiers} onDeplacer={gestion.onDeplacer} />
          <button type="button" onClick={() => gestion.onRenommerDocument(doc)} title="Renommer" style={petitBouton}><Pencil size={13} /></button>
          <button type="button" onClick={() => gestion.onTelecharger(doc)} title="Télécharger" style={petitBouton}><Download size={14} /></button>
          <button type="button" onClick={() => gestion.onSupprimerDocument(doc)} title="Supprimer" style={petitBouton}><Trash2 size={14} /></button>
        </span>
      )}
    </div>
  )
}

/**
 * @param donnees  { dossiers, plans, versions, documents, liens }
 * @param ouvert   null (racine), DOSSIER_PLANS ou l'id d'un dossier
 * @param gestion  absent en consultation ; sinon les gestes du module
 * @param racine   faux : pas de racine (extérieur, base sans la 095) — on
 *                 reste du côté « Plans »
 */
export function ExplorateurDocuments({
  donnees, ouvert, onOuvrirDossier, onOuvrirPlan, onOuvrirDocument,
  gestion = null, racine = true, nbPastilles = null, dossiersPermis = true, compact = false,
}) {
  const { dossiers = [], plans = [], versions = [], documents = [], liens = new Map() } = donnees
  const contenu = contenuDossier({ dossiers, plans, documents }, ouvert)
  const nombres = effectifs({ dossiers, plans, documents })
  const fil = filAriane(dossiers, ouvert).filter((f) => racine || f.id !== null)
  const cotePlans = estCotePlans(dossiers, ouvert)

  const { glisse, poignee } = useGlisserDocuments({
    actif: !!gestion,
    verifier: (element, cible) => gestion.verifierDepot(element, cible),
    onDeposer: (element, cible) => gestion.onDeplacer(element, cible),
    onRefus: (motif) => gestion.onRefus?.(motif),
  })

  const actionsDossier = (d) => gestion && (
    <>
      <button type="button" onClick={() => gestion.onRenommerDossier(d)} title="Renommer le dossier" style={petitBouton}><Pencil size={13} /></button>
      <button type="button" onClick={() => gestion.onSupprimerDossier(d)} title="Supprimer le dossier" style={petitBouton}><Trash2 size={14} /></button>
    </>
  )

  const peutCreerDossier = gestion && dossiersPermis && (ouvert == null || ouvert === DOSSIER_PLANS)
  const vide = contenu.dossiers.length === 0 && contenu.plans.length === 0 && contenu.documents.length === 0 && ouvert != null
  const grille = { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${compact ? 180 : 240}px, 1fr))`, gap: 10 }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Fil d'Ariane : chaque étape reçoit aussi un document glissé */}
      {fil.length > 1 && (
        <nav aria-label="Emplacement" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
          {fil.map((etape, i) => {
            const dernier = i === fil.length - 1
            return (
              <span key={etape.id ?? 'racine'} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                {i > 0 && <ChevronRight size={14} color="#9C9591" />}
                <button type="button" data-cible-dossier={cleCible(etape.id)} onClick={() => !dernier && onOuvrirDossier(etape.id)}
                  aria-current={dernier ? 'page' : undefined}
                  style={{ minHeight: 36, padding: '0 8px', border: 'none', borderRadius: 2, background: 'none', cursor: dernier ? 'default' : 'pointer', fontSize: 14, fontWeight: dernier ? 600 : 400, color: dernier ? '#1F1B17' : 'var(--affaire-accent, #2A8A4E)', ...contourCible(glisse, etape.id) }}>
                  {etape.nom}
                </button>
              </span>
            )
          })}
        </nav>
      )}

      {(ouvert == null || contenu.dossiers.length > 0 || peutCreerDossier) && (
        <div style={grille}>
          {ouvert == null && (
            <TuileDossier id={DOSSIER_PLANS} nom="Plans" nombre={nombres.get(DOSSIER_PLANS) ?? 0} verrou glisse={glisse}
              onOuvrir={() => onOuvrirDossier(DOSSIER_PLANS)} />
          )}
          {contenu.dossiers.map((d) => (
            <TuileDossier key={d.id} id={d.id} nom={d.nom} nombre={nombres.get(d.id) ?? 0} glisse={glisse}
              onOuvrir={() => onOuvrirDossier(d.id)} actions={actionsDossier(d)} />
          ))}
          {peutCreerDossier && (
            <button type="button" onClick={() => gestion.onNouveauDossier(ouvert === DOSSIER_PLANS)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '8px 12px', border: '0.5px dashed rgba(0,0,0,0.25)', borderRadius: 3, background: 'transparent', cursor: 'pointer', fontSize: 13, color: '#5E5854' }}>
              <FolderPlus size={20} strokeWidth={1.5} /> {ouvert === DOSSIER_PLANS ? 'Nouveau sous-dossier' : 'Nouveau dossier'}
            </button>
          )}
        </div>
      )}

      {contenu.plans.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${compact ? 170 : 200}px, 1fr))`, gap: 12 }}>
          {contenu.plans.map((plan) => {
            const version = versionCourante(versions, plan.id)
            const element = { sorte: 'plan', id: plan.id, dossier_id: plan.dossier_id ?? null, nom: plan.nom }
            const p = poignee(element)
            const nb = nbPastilles?.(plan.id) ?? 0
            if (!gestion) {
              const apercu = version && liens.get(version.chemin_apercu)
              return (
                <button key={plan.id} type="button" onClick={() => onOuvrirPlan(plan)}
                  style={{ width: '100%', padding: 0, border: '0.5px solid rgba(0,0,0,0.12)', background: 'white', cursor: 'pointer', textAlign: 'left', display: 'flex', flexDirection: 'column' }}>
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '4 / 3', background: '#F1EFE8', overflow: 'hidden' }}>
                    {apercu
                      ? <img src={apercu} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', background: 'white' }} />
                      : <IconePlans size={28} color="#C9C4C0" />}
                  </span>
                  <span style={{ padding: '10px 12px', minHeight: 44 }}>
                    <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: '#1F1B17' }}>{plan.nom}</span>
                    <span style={{ display: 'block', fontSize: 12, color: '#9C9591' }}>
                      {version ? `Indice ${version.indice}` : ''}{nb ? ` · ${nb} pastille${nb > 1 ? 's' : ''}` : ''}
                    </span>
                  </span>
                </button>
              )
            }
            return (
              <div key={plan.id} {...p} style={{ ...p.style, position: 'relative', opacity: glisse?.element?.id === plan.id ? 0.4 : 1 }}>
                <CartePlan
                  plan={plan}
                  version={version}
                  nbPastilles={nb}
                  liens={liens}
                  peutGerer
                  onOuvrir={() => onOuvrirPlan(plan)}
                  onVersion={() => gestion.onNouvelleVersion(plan)}
                  onRenommer={(nom) => gestion.onRenommerPlan(plan, nom)}
                  onSupprimer={() => gestion.onSupprimerPlan(plan)}
                  actionsEnPlus={<MenuDeplacer element={element} dossiers={dossiers} onDeplacer={gestion.onDeplacer} />}
                />
              </div>
            )
          })}
        </div>
      )}

      {contenu.documents.length > 0 && (
        <div style={grille}>
          {contenu.documents.map((doc) => (
            <CarteDocument key={doc.id} document={doc} dossiers={dossiers} gestion={gestion} poignee={poignee} glisse={glisse}
              onOuvrir={() => onOuvrirDocument(doc)} />
          ))}
        </div>
      )}

      {vide && (
        <div style={{ background: 'white', border: '0.5px dashed rgba(0,0,0,0.15)', padding: '32px 20px', textAlign: 'center', fontSize: 13, color: '#5E5854' }}>
          {cotePlans ? 'Aucun plan ici.' : 'Ce dossier est vide.'}
          {gestion && (cotePlans
            ? ' Importez le jeu de plans en PDF : chaque page devient un plan, annotable dans les remarques.'
            : ' Ajoutez des documents, ou glissez-en un ici depuis un autre dossier.')}
        </div>
      )}

      {/* Ce qui suit le doigt pendant un glisser */}
      {glisse && createPortal(
        <div aria-hidden style={{ position: 'fixed', left: glisse.x + 14, top: glisse.y + 10, zIndex: 2000, pointerEvents: 'none', maxWidth: 280, padding: '8px 12px', background: '#1F1B17', color: '#F5F1E9', borderRadius: 3, fontSize: 12, boxShadow: '0 10px 24px -10px rgba(0,0,0,0.6)' }}>
          <span style={{ display: 'block', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{glisse.element.nom}</span>
          {glisse.motif && <span style={{ display: 'block', marginTop: 4, color: '#F4B9A8' }}>{glisse.motif}</span>}
        </div>,
        window.document.body,
      )}
    </div>
  )
}
