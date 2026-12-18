import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useOuvertureRecherche } from '../../../shared/recherche/useOuvertureRecherche'
import { Upload } from 'lucide-react'
import { usePlans } from '../comptes-rendus/usePlans'
import { ImportPlan } from '../comptes-rendus/ImportPlan'
import { PlanPleinEcran } from '../comptes-rendus/PlanPleinEcran'
import { versionCourante, indiceSuivant, cheminsAGarder } from '../comptes-rendus/plansLogique'
import { garderImages } from '../comptes-rendus/horsLigne/images'
import { ModaleConfirmation } from '../../../shared/components/ModaleConfirmation'
import { ImportPlans } from './ImportPlans'
import { ExplorateurDocuments } from './ExplorateurDocuments'
import { VisionneuseDocument } from './VisionneuseDocument'
import { ModaleNom } from './ModaleNom'
import { useDocuments } from './useDocuments'
import { garderDocuments } from './documentsLocaux'
import { telechargerDocument } from './documentsDonnees'
import {
  DOSSIER_PLANS, depot, dossierValide, estCotePlans, motifNomDossier, refusFichier,
  cheminsDocumentsAGarder,
} from './documentsLogique'

// ─── Documents de l'affaire ──────────────────────────────────────────────────
//
// Ancien module « Plans » (migration 095) : les plans, annotables dans les
// remarques, et tous les autres documents de l'affaire (fiches produits,
// attestations…), rangés dans des dossiers libres comme dans un Drive. Le
// dossier ouvert est dans l'adresse (`?dossier=plans|<id>`), pour survivre à
// un rechargement. Ouvert avec du réseau, le module recopie sur l'appareil
// les images de tous les plans et tous les documents : la visite les lit sans
// réseau. Sans la migration 095, seul le côté « Plans » existe.

const fmtJour = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '')
const estPlanLisible = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name) || f.type.startsWith('image/')

export default function DocumentsModule({ lectureSeule = false }) {
  const { affaireId } = useParams()
  const [params, setParams] = useSearchParams()
  const plansCr = usePlans(affaireId)
  const docs = useDocuments(affaireId)
  const { plans, versions, liens, obtenirLiens } = plansCr
  const permis = docs.disponible // migration 095 passée

  const demande = params.get('dossier')
  // Un dossier supprimé ailleurs (ou un ancien lien) ramène à la racine
  const ouvert = !permis ? DOSSIER_PLANS : (docs.charge && !dossierValide(docs.dossiers, demande) ? null : demande)
  const ouvrirDossier = useCallback((id) => {
    setParams((p) => { const n = new URLSearchParams(p); if (id == null) n.delete('dossier'); else n.set('dossier', id); return n })
  }, [setParams])

  const [planOuvert, setPlanOuvert] = useState(null)
  const [docOuvert, setDocOuvert] = useState(null)
  const [jeu, setJeu] = useState(null) // { fichiers, dossierId } : import de plans
  const [version, setVersion] = useState(null) // { fichier, plan }
  const [nommer, setNommer] = useState(null) // { sorte: 'dossier'|'document', objet?, dansPlans? }
  const [aSupprimer, setASupprimer] = useState(null) // { sorte, objet }
  const [envoi, setEnvoi] = useState(null) // { fait, total, echecs, fini }
  const [message, setMessage] = useState(null) // { texte, erreur }
  const [depotFichiers, setDepotFichiers] = useState(false) // fichiers de l'ordinateur au-dessus
  const [copie, setCopie] = useState(null)
  const champFichiers = useRef(null)

  const signaler = (texte, erreur = true) => setMessage(texte ? { texte, erreur } : null)
  useEffect(() => {
    if (!message || message.erreur) return undefined
    const t = setTimeout(() => setMessage(null), 4000)
    return () => clearTimeout(t)
  }, [message])

  // Aperçus des plans affichés
  useEffect(() => {
    const chemins = plans.map((p) => versionCourante(versions, p.id)?.chemin_apercu).filter(Boolean)
    if (chemins.length) obtenirLiens(chemins).catch((err) => console.warn('Plans :', err))
  }, [plans, versions, obtenirLiens])

  // Copie sur l'appareil pour la visite sans réseau : images des plans, puis documents
  useEffect(() => {
    if (!plansCr.charge || !docs.charge || !navigator.onLine) return undefined
    let abandon = false
    ;(async () => {
      const cheminsPlans = cheminsAGarder(plans, versions)
      const cheminsDocs = cheminsDocumentsAGarder(docs.documents)
      const p = cheminsPlans.length ? await garderImages(cheminsPlans, obtenirLiens) : { gardees: 0 }
      const d = await garderDocuments(affaireId, cheminsDocs, telechargerDocument)
      if (!abandon) setCopie({ gardes: p.gardees + d.gardes, total: cheminsPlans.length + cheminsDocs.length })
    })().catch(() => {})
    return () => { abandon = true }
  }, [affaireId, plansCr.charge, docs.charge, plans, versions, docs.documents, obtenirLiens])

  const essayer = (fn) => async (...args) => {
    setMessage(null)
    try { await fn(...args) } catch (err) { signaler(err?.message ?? String(err)) }
  }

  // ── Envoi de fichiers dans un dossier ──
  const envoyer = async (fichiers, cible) => {
    if (!fichiers.length) return
    if (estCotePlans(docs.dossiers, cible)) {
      const lisibles = fichiers.filter(estPlanLisible)
      if (lisibles.length < fichiers.length) signaler('Seuls les PDF et les images deviennent des plans ; les autres fichiers vont dans un autre dossier.')
      if (lisibles.length) setJeu({ fichiers: lisibles, dossierId: cible === DOSSIER_PLANS ? null : cible })
      return
    }
    const echecs = []
    setEnvoi({ fait: 0, total: fichiers.length, echecs, fini: false })
    for (const [k, f] of fichiers.entries()) {
      const refus = refusFichier(f)
      if (refus) echecs.push(refus)
      else {
        try { await docs.envoyerDocument(f, cible) } catch (err) { echecs.push(`${f.name} : ${err?.message ?? err}`) }
      }
      setEnvoi({ fait: k + 1, total: fichiers.length, echecs: [...echecs], fini: false })
    }
    await docs.recharger().catch(() => {})
    setEnvoi({ fait: fichiers.length, total: fichiers.length, echecs, fini: true })
    if (!echecs.length) {
      setEnvoi(null)
      signaler(`${fichiers.length} document${fichiers.length > 1 ? 's' : ''} ajouté${fichiers.length > 1 ? 's' : ''}.`, false)
    }
  }

  // ── Fichiers glissés depuis l'ordinateur ──
  const avecFichiers = (e) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  const survolFichiers = (e) => {
    if (lectureSeule || !avecFichiers(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!depotFichiers) setDepotFichiers(true)
  }
  const deposerFichiers = (e) => {
    if (lectureSeule || !avecFichiers(e)) return
    e.preventDefault()
    setDepotFichiers(false)
    const sous = e.target.closest?.('[data-cible-dossier]')
    const cle = sous?.getAttribute('data-cible-dossier')
    const cible = sous ? (cle === '' ? null : cle) : ouvert
    envoyer([...(e.dataTransfer.files ?? [])], permis ? cible : DOSSIER_PLANS)
  }

  // ── Déplacer (glisser ou menu) ──
  const deplacer = essayer(async (element, cible) => {
    const verdict = depot(element, cible, docs.dossiers)
    if (!verdict.ok) { signaler(verdict.motif); return }
    if (verdict.inchange) return
    if (element.sorte === 'plan') {
      await docs.deplacerPlan(element.id, verdict.dossierId)
      await plansCr.recharger()
    } else {
      await docs.deplacerDocument(element.id, verdict.dossierId)
    }
  })

  const telecharger = essayer(async (doc) => {
    const blob = await docs.lire(doc.chemin)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = doc.nom_fichier || doc.nom
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  })

  const gestion = lectureSeule ? null : {
    verifierDepot: (element, cible) => depot(element, cible, docs.dossiers),
    onDeplacer: deplacer,
    onRefus: (motif) => motif && signaler(motif),
    onNouveauDossier: (dansPlans) => setNommer({ sorte: 'dossier', dansPlans }),
    onRenommerDossier: (d) => setNommer({ sorte: 'dossier', objet: d, dansPlans: d.dans_plans }),
    onSupprimerDossier: (d) => setASupprimer({ sorte: 'dossier', objet: d }),
    onRenommerDocument: (doc) => setNommer({ sorte: 'document', objet: doc }),
    onSupprimerDocument: (doc) => setASupprimer({ sorte: 'document', objet: doc }),
    onTelecharger: telecharger,
    onNouvelleVersion: (plan) => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'application/pdf,image/*'
      input.onchange = () => { const f = input.files?.[0]; if (f) setVersion({ fichier: f, plan }) }
      input.click()
    },
    onRenommerPlan: essayer((plan, nom) => plansCr.renommer(plan.id, nom)),
    onSupprimerPlan: essayer((plan) => plansCr.supprimer(plan)),
  }

  // Recherche du bandeau : un dossier se crée à la racine (dossiers libres,
  // migration 095)
  useOuvertureRecherche({
    'nouveau-dossier': ({ params }) => {
      if (lectureSeule || !permis) return params
      setNommer({ sorte: 'dossier', dansPlans: false })
      params.delete('dossier')
      return params
    },
  }, { pret: docs.charge })

  if (!plansCr.disponible) {
    return <p style={{ fontSize: 13, color: '#5E5854' }}>Les plans demandent la migration 041 dans Supabase.</p>
  }

  const cotePlans = estCotePlans(docs.dossiers, ouvert)
  const versionOuverte = planOuvert && versionCourante(versions, planOuvert.id)
  const horsLigne = typeof navigator !== 'undefined' && !navigator.onLine
  const charge = plansCr.charge && docs.charge
  const contenuSupprime = aSupprimer?.sorte === 'dossier'
    ? (aSupprimer.objet.dans_plans ? plans : docs.documents).filter((x) => x.dossier_id === aSupprimer.objet.id).length
    : 0

  return (
    <div onDragOver={survolFichiers} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDepotFichiers(false) }} onDrop={deposerFichiers}
      style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1100, minHeight: 320, position: 'relative', outline: depotFichiers ? '2px dashed var(--affaire-accent, #2A8A4E)' : 'none', outlineOffset: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <p style={{ flex: 1, margin: 0, fontSize: 12, color: '#9C9591' }}>
          {!charge ? 'Chargement…' : `${plans.length} plan${plans.length > 1 ? 's' : ''} · ${docs.documents.length} document${docs.documents.length > 1 ? 's' : ''}`}
          {horsLigne
            ? ' · sans réseau : lus sur cet appareil'
            : copie && copie.total > 0 && (copie.gardes >= copie.total
              ? ' · tous gardés sur cet appareil pour la visite sans réseau'
              : ' · copie partielle sur cet appareil (mémoire réservée pleine)')}
        </p>
        {!lectureSeule && (
          <>
            <button type="button" onClick={() => champFichiers.current?.click()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 40, padding: '0 16px', border: 'none', borderRadius: 3, background: 'var(--affaire-accent, #2A8A4E)', color: 'white', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              <Upload size={15} /> {cotePlans ? 'Importer des plans' : 'Ajouter des documents'}
            </button>
            <input ref={champFichiers} type="file" multiple hidden accept={cotePlans ? 'application/pdf,image/*' : undefined}
              onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; envoyer(f, ouvert) }} />
          </>
        )}
      </div>

      {!permis && docs.charge && (
        <p style={{ margin: 0, fontSize: 12, color: '#92400E', background: '#FFFBEB', padding: '8px 12px' }}>
          Ranger d’autres documents que les plans demande la migration 095 dans Supabase.
        </p>
      )}
      {!lectureSeule && charge && permis && (
        <p style={{ margin: 0, fontSize: 12, color: '#9C9591' }}>
          Glissez un document sur un dossier pour l’y ranger (au doigt : appui long, puis glisser), ou déposez ici des fichiers de l’ordinateur.
        </p>
      )}
      {message && (
        <p role={message.erreur ? 'alert' : 'status'} style={{ margin: 0, fontSize: 13, color: message.erreur ? '#B8412C' : 'var(--affaire-accent, #2A8A4E)' }}>
          {message.texte}
          {message.erreur && <button type="button" onClick={() => setMessage(null)} style={{ marginLeft: 8, border: 'none', background: 'none', color: '#9C9591', cursor: 'pointer', fontSize: 12 }}>Fermer</button>}
        </p>
      )}
      {envoi && (
        <div style={{ background: 'white', border: '0.5px solid rgba(0,0,0,0.1)', padding: '10px 14px', fontSize: 13, color: '#1F1B17' }}>
          {envoi.fini ? `Envoi terminé : ${envoi.total - envoi.echecs.length} sur ${envoi.total}.` : `Envoi ${envoi.fait} / ${envoi.total}…`}
          {envoi.echecs.map((e) => <p key={e} style={{ margin: '4px 0 0', fontSize: 12, color: '#B8412C' }}>{e}</p>)}
          {envoi.fini && <button type="button" onClick={() => setEnvoi(null)} style={{ marginTop: 6, border: 'none', background: 'none', color: '#9C9591', cursor: 'pointer', fontSize: 12, padding: 0 }}>Fermer</button>}
        </div>
      )}

      {charge && (
        <ExplorateurDocuments
          donnees={{ dossiers: docs.dossiers, plans, versions, documents: docs.documents, liens }}
          ouvert={ouvert}
          racine={permis}
          dossiersPermis={permis}
          onOuvrirDossier={ouvrirDossier}
          onOuvrirPlan={setPlanOuvert}
          onOuvrirDocument={setDocOuvert}
          gestion={gestion}
        />
      )}

      {planOuvert && (
        <PlanPleinEcran
          titre={planOuvert.nom}
          sousTitre={versionOuverte ? `Indice ${versionOuverte.indice} · ${fmtJour(versionOuverte.created_at)}` : null}
          version={versionOuverte}
          obtenirLiens={obtenirLiens}
          onFermer={() => setPlanOuvert(null)}
        />
      )}
      {docOuvert && <VisionneuseDocument key={docOuvert.id} document={docOuvert} lire={docs.lire} onFermer={() => setDocOuvert(null)} />}

      {jeu && <ImportPlans fichiers={jeu.fichiers} dossierId={jeu.dossierId} plansCr={plansCr} onFermer={() => setJeu(null)} />}

      {version && (
        <ImportPlan
          fichier={version.fichier}
          planExistant={version.plan}
          indice={indiceSuivant(versionCourante(versions, version.plan.id)?.indice)}
          onImporter={(options) => plansCr.nouvelleVersion(version.plan, options)}
          onFermer={() => setVersion(null)}
        />
      )}

      {nommer?.sorte === 'dossier' && (
        <ModaleNom
          titre={nommer.objet ? 'Renommer le dossier' : nommer.dansPlans ? 'Nouveau sous-dossier de « Plans »' : 'Nouveau dossier'}
          libelle="Nom du dossier"
          initial={nommer.objet?.nom ?? ''}
          bouton={nommer.objet ? 'Renommer' : 'Créer'}
          verifier={(nom) => motifNomDossier(nom, docs.dossiers, { dansPlans: !!nommer.dansPlans, sauf: nommer.objet?.id ?? null })}
          onValider={(nom) => (nommer.objet ? docs.renommerDossier(nommer.objet.id, nom) : docs.creerDossier({ nom, dansPlans: !!nommer.dansPlans }))}
          onFermer={() => setNommer(null)}
        />
      )}
      {nommer?.sorte === 'document' && (
        <ModaleNom
          titre="Renommer le document"
          libelle={`Nom affiché (fichier : ${nommer.objet.nom_fichier})`}
          initial={nommer.objet.nom}
          bouton="Renommer"
          verifier={(nom) => (nom.trim() ? null : 'Donnez un nom au document.')}
          onValider={(nom) => docs.renommerDocument(nommer.objet.id, nom)}
          onFermer={() => setNommer(null)}
        />
      )}

      {aSupprimer && (
        <ModaleConfirmation
          danger
          titre={aSupprimer.sorte === 'dossier' ? `Supprimer le dossier « ${aSupprimer.objet.nom} » ?` : `Supprimer « ${aSupprimer.objet.nom} » ?`}
          texte={aSupprimer.sorte === 'dossier'
            ? (contenuSupprime
              ? `Aucun document n’est supprimé : ${contenuSupprime === 1 ? 'celui qu’il contient revient' : `les ${contenuSupprime} qu’il contient reviennent`} ${aSupprimer.objet.dans_plans ? 'dans « Plans »' : 'hors dossier'}.`
              : 'Le dossier est vide.')
            : `Le fichier ${aSupprimer.objet.nom_fichier} sera retiré de l’affaire, et de la tablette à sa prochaine mise à jour.`}
          libelle="Supprimer"
          onConfirmer={async () => {
            try {
              if (aSupprimer.sorte === 'dossier') {
                await docs.supprimerDossier(aSupprimer.objet.id)
                if (aSupprimer.objet.dans_plans) await plansCr.recharger()
                if (ouvert === aSupprimer.objet.id) ouvrirDossier(aSupprimer.objet.dans_plans ? DOSSIER_PLANS : null)
              } else {
                await docs.supprimerDocument(aSupprimer.objet)
              }
            } catch (err) {
              signaler(err?.message ?? String(err))
            }
            setASupprimer(null)
          }}
          onAnnuler={() => setASupprimer(null)}
        />
      )}
    </div>
  )
}
