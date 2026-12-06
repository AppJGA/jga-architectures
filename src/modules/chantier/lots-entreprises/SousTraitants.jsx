import { useEffect, useState } from 'react'
import { Plus, Pencil, X } from 'lucide-react'
import { formatEuros } from '../../../shared/montants'
import { ModaleConfirmation } from '../../../shared/components/ModaleConfirmation'

// ─── Sous-traitants d'un lot ──────────────────────────────────────────────────
//
// Plusieurs par lot (demande de l'agence) : la fiche du carnet si elle y est,
// à défaut un nom libre ; montant sous-traité, montant facturé cumulé,
// prestations, paiement direct par le maître d'ouvrage. Le nom est gardé
// à part de la fiche : il reste lisible si la fiche disparaît du carnet.

const VERT = '#2A8A4E'
const CHAMP = { width: '100%', height: 38, padding: '0 10px', fontSize: 13, border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2, background: '#FAFAF9', boxSizing: 'border-box' }
const ETIQUETTE = { display: 'block', fontSize: 11, fontWeight: 500, color: 'var(--jga-beige)', letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: 4 }
const nombreOuNull = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

function ModaleSousTraitant({ sousTraitant, entreprises, onEnregistrer, onFermer }) {
  const [entrepriseId, setEntrepriseId] = useState(sousTraitant?.entreprise_id ?? '')
  const [nom, setNom] = useState(sousTraitant?.nom ?? '')
  const [montant, setMontant] = useState(sousTraitant?.montant_ht ?? '')
  const [facture, setFacture] = useState(sousTraitant?.facture_cumule_ht ?? '')
  const [prestations, setPrestations] = useState(sousTraitant?.prestations ?? '')
  const [paiementDirect, setPaiementDirect] = useState(!!sousTraitant?.paiement_direct)
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape') onFermer() }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [onFermer])

  // Choisir une fiche du carnet reprend son nom
  const choisirEntreprise = (id) => {
    setEntrepriseId(id)
    const e = entreprises.find(x => x.id === id)
    if (e) setNom(e.raison_sociale)
  }

  const valider = async () => {
    setEnCours(true)
    setErreur(null)
    const { error } = await onEnregistrer({
      ...(sousTraitant?.id ? { id: sousTraitant.id } : {}),
      entreprise_id: entrepriseId || null,
      nom: nom.trim(),
      montant_ht: nombreOuNull(montant),
      facture_cumule_ht: nombreOuNull(facture),
      prestations: prestations.trim() || null,
      paiement_direct: paiementDirect,
    })
    setEnCours(false)
    if (error) setErreur(error.message ?? 'Enregistrement impossible.')
    else onFermer()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div role="dialog" aria-modal="true" style={{ background: 'white', padding: 24, width: '100%', maxWidth: 480, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: 0 }}>{sousTraitant ? 'Modifier le sous-traitant' : 'Nouveau sous-traitant'}</h2>
          <button type="button" onClick={onFermer} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)' }}><X size={18} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label><span style={ETIQUETTE}>Fiche du carnet d’adresses</span>
            <select value={entrepriseId} onChange={e => choisirEntreprise(e.target.value)} style={CHAMP}>
              <option value="">— Aucune (nom libre) —</option>
              {entreprises.map(e => <option key={e.id} value={e.id}>{e.raison_sociale}{e.ville ? ` · ${e.ville}` : ''}</option>)}
            </select>
          </label>
          <label><span style={ETIQUETTE}>Nom *</span>
            <input value={nom} onChange={e => setNom(e.target.value)} style={CHAMP} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label><span style={ETIQUETTE}>Montant sous-traité HT</span>
              <input type="number" step="0.01" value={montant} onChange={e => setMontant(e.target.value)} style={CHAMP} />
            </label>
            <label><span style={ETIQUETTE}>Facturé cumulé HT</span>
              <input type="number" step="0.01" value={facture} onChange={e => setFacture(e.target.value)} style={CHAMP} />
            </label>
          </div>
          <label><span style={ETIQUETTE}>Prestations sous-traitées</span>
            <textarea value={prestations} onChange={e => setPrestations(e.target.value)} rows={2} style={{ ...CHAMP, height: 'auto', padding: '8px 10px', resize: 'none' }} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={paiementDirect} onChange={e => setPaiementDirect(e.target.checked)} style={{ width: 18, height: 18, accentColor: VERT }} />
            Paiement direct par le maître d’ouvrage
          </label>
        </div>
        {erreur && <p role="alert" style={{ fontSize: 12, color: '#B8412C', marginTop: 10 }}>{erreur}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button type="button" onClick={onFermer} style={{ padding: '8px 14px', border: '0.5px solid rgba(0,0,0,0.15)', background: 'none', fontSize: 12, cursor: 'pointer', borderRadius: 2 }}>Annuler</button>
          <button type="button" onClick={valider} disabled={enCours || !nom.trim()}
            style={{ padding: '8px 16px', border: 'none', background: VERT, color: 'white', fontSize: 12, fontWeight: 500, cursor: 'pointer', borderRadius: 2, opacity: enCours || !nom.trim() ? 0.5 : 1 }}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CarteSousTraitants({ lotId, sousTraitants, entreprises, lectureSeule, onEnregistrer, onSupprimer }) {
  const [fenetre, setFenetre] = useState(null) // null | 'nouveau' | ligne
  const [aSupprimer, setASupprimer] = useState(null)
  const [erreur, setErreur] = useState(null)
  const duLot = sousTraitants.filter(s => s.lot_id === lotId)

  return (
    <div style={{ backgroundColor: 'white', padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase', margin: 0 }}>
          Sous-traitants
        </p>
        {!lectureSeule && (
          <button type="button" onClick={() => setFenetre('nouveau')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: VERT, background: 'none', border: 'none', cursor: 'pointer' }}>
            <Plus size={11} /> Ajouter
          </button>
        )}
      </div>
      {duLot.length === 0 ? (
        <p style={{ fontSize: 12, color: 'var(--jga-beige)', fontStyle: 'italic', margin: 0 }}>Aucun sous-traitant déclaré</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {duLot.map(st => (
            <div key={st.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 10px', background: '#FAFAF9' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17', margin: 0 }}>
                  {st.nom}
                  {st.paiement_direct && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 500, color: VERT, background: 'rgba(42,138,78,0.12)', padding: '1px 6px', borderRadius: 3 }}>Paiement direct</span>}
                </p>
                <p style={{ fontSize: 12, color: '#5E5854', margin: '2px 0 0' }}>
                  {[
                    st.montant_ht != null ? `${formatEuros(st.montant_ht)} HT sous-traités` : null,
                    st.facture_cumule_ht != null ? `${formatEuros(st.facture_cumule_ht)} HT facturés` : null,
                  ].filter(Boolean).join(' · ') || 'Montants non renseignés'}
                </p>
                {st.prestations && <p style={{ fontSize: 12, color: '#9C9591', margin: '2px 0 0', whiteSpace: 'pre-wrap' }}>{st.prestations}</p>}
              </div>
              {!lectureSeule && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" onClick={() => setFenetre(st)} title="Modifier" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)', padding: 4 }}><Pencil size={12} /></button>
                  <button type="button" onClick={() => setASupprimer(st)} title="Supprimer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', padding: 4 }}><X size={13} /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {erreur && <p role="alert" style={{ fontSize: 12, color: '#B8412C', marginTop: 8 }}>{erreur}</p>}

      {fenetre && (
        <ModaleSousTraitant
          sousTraitant={fenetre === 'nouveau' ? null : fenetre}
          entreprises={entreprises}
          onEnregistrer={(champs) => onEnregistrer({ ...champs, lot_id: lotId, ...(fenetre === 'nouveau' ? { ordre: duLot.length } : {}) })}
          onFermer={() => setFenetre(null)}
        />
      )}
      {aSupprimer && (
        <ModaleConfirmation
          danger
          titre={`Retirer ${aSupprimer.nom} des sous-traitants ?`}
          texte="Le sous-traitant est retiré de ce lot. Sa fiche du carnet d’adresses, s’il en a une, reste."
          libelle="Retirer"
          onConfirmer={async () => {
            const { error } = await onSupprimer(aSupprimer.id)
            setErreur(error ? error.message : null)
            setASupprimer(null)
          }}
          onAnnuler={() => setASupprimer(null)}
        />
      )}
    </div>
  )
}
