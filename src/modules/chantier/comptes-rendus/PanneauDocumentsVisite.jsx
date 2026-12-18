import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { Panneau } from './PanneauxVisite'
import { useAuth } from '../../../core/auth/useAuth'
import { useDocuments } from '../documents/useDocuments'
import { ExplorateurDocuments } from '../documents/ExplorateurDocuments'
import { VisionneuseDocument } from '../documents/VisionneuseDocument'
import { DOSSIER_PLANS } from '../documents/documentsLogique'
import { PlanPleinEcran } from './PlanPleinEcran'
import { usePlansCr } from './PlansContexte'
import { versionCourante } from './plansLogique'
import { infosStatut } from './crLogique'

// ─── Bouton « Documents » du mode Visite ─────────────────────────────────────
//
// Les documents de l'affaire (module « Documents »), sans quitter la visite,
// rangés comme au bureau mais en consultation seule. Un plan s'ouvre en plein
// écran avec les pastilles des remarques de cette visite ; un autre document
// dans la visionneuse. Images et fichiers lus sur les copies emportées sur
// l'appareil sans réseau. Un intervenant extérieur ne voit que « Plans » (la
// base ne lui rend aucun autre document).

export function PanneauDocumentsVisite({ onFermer }) {
  const { affaireId } = useParams()
  const { estAgence } = useAuth()
  const { plans, versions, pastilles, remarques, liens, obtenirLiens } = usePlansCr()
  const docs = useDocuments(affaireId)
  const racine = estAgence !== false && docs.disponible
  const [dossier, setDossier] = useState(null)
  const [ouvert, setOuvert] = useState(null)
  const [selection, setSelection] = useState(null)
  const [docOuvert, setDocOuvert] = useState(null)

  useEffect(() => {
    const chemins = plans.map((p) => versionCourante(versions, p.id)?.chemin_apercu).filter(Boolean)
    if (chemins.length) obtenirLiens(chemins).catch(() => {})
  }, [plans, versions, obtenirLiens])

  const plan = plans.find((p) => p.id === ouvert)
  if (plan) {
    const siennes = pastilles.filter((p) => p.plan_id === plan.id)
    // Version des pastilles de la visite (CR émis), sinon la dernière
    const version = versions.find((v) => v.id === siennes[0]?.version_id) ?? versionCourante(versions, plan.id)
    const parRemarque = new Map(remarques.map((r) => [r.id, r]))
    const choisie = siennes.find((p) => p.id === selection)
    const remarque = choisie && parRemarque.get(choisie.remarque_id)
    return (
      <PlanPleinEcran
        titre={plan.nom}
        sousTitre={`${version ? `Indice ${version.indice} · ` : ''}${siennes.length} pastille${siennes.length > 1 ? 's' : ''} de la visite`}
        version={version}
        obtenirLiens={obtenirLiens}
        idActive={selection}
        pastilles={siennes.map((p) => {
          const r = parRemarque.get(p.remarque_id)
          return { id: p.id, x: p.x, y: p.y, numero: r?.numero, couleur: r ? infosStatut(r).couleur : '#9C9591', titre: r?.description }
        })}
        onPastille={(p) => setSelection(p.id)}
        onFermer={() => { setOuvert(null); setSelection(null) }}
        enfants={remarque && (
          <div style={{ position: 'absolute', left: 12, bottom: 'calc(12px + env(safe-area-inset-bottom))', right: 72, maxWidth: 460, background: 'white', border: '0.5px solid rgba(0,0,0,0.12)', boxShadow: '0 10px 24px -12px rgba(0,0,0,0.45)', padding: '12px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              {remarque.numero != null && <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: '#2A8A4E' }}>n°{remarque.numero}</span>}
              <span style={{ fontSize: 11, fontWeight: 500, color: infosStatut(remarque).couleur, background: infosStatut(remarque).fond, borderRadius: 3, padding: '2px 6px' }}>{infosStatut(remarque).libelle}</span>
              <span style={{ flex: 1 }} />
              <button type="button" onClick={() => setSelection(null)} aria-label="Fermer la remarque"
                style={{ minWidth: 44, minHeight: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}>
                <X size={16} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 14, color: '#1F1B17' }}>{remarque.description}</p>
          </div>
        )}
      />
    )
  }

  if (docOuvert) {
    return <VisionneuseDocument key={docOuvert.id} document={docOuvert} lire={docs.lire} onFermer={() => setDocOuvert(null)} />
  }

  return (
    <Panneau titre="Documents de l’affaire" onFermer={onFermer}>
      {plans.length === 0 && docs.documents.length === 0 && docs.dossiers.length === 0 ? (
        <p style={{ margin: 0, fontSize: 14, color: '#5E5854' }}>Aucun document pour cette affaire : ils s’importent dans le module « Documents ».</p>
      ) : (
        <ExplorateurDocuments
          compact
          donnees={{ dossiers: docs.dossiers, plans, versions, documents: docs.documents, liens }}
          ouvert={racine ? dossier : (dossier ?? DOSSIER_PLANS)}
          racine={racine}
          onOuvrirDossier={setDossier}
          onOuvrirPlan={(p) => setOuvert(p.id)}
          onOuvrirDocument={setDocOuvert}
          nbPastilles={(id) => pastilles.filter((x) => x.plan_id === id).length}
        />
      )}
    </Panneau>
  )
}
