import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Plus, MoreHorizontal, Mail, Pencil, X, Check, Search, ArrowLeftRight,
} from 'lucide-react'
import { IconeEntreprisesLots } from '../../../shared/icones/IconesAffaire'
import { ordonnerPersonnes, libellePersonne } from '../../../shared/lots/personnesEntreprise'
import { useLotsEntreprises, useEntreprises } from '../../../shared/hooks/useLotsEntreprises'
import { supabase } from '../../../core/supabase/client'
import { numeroLot, lireNumeroSaisi } from '../../../shared/lots/numeroLot'
import { PALETTE_LOTS, couleurLibre, couleurDuLot, teintePale } from '../../../shared/lots/couleursLots'
import { ttcDe, tvaAffaire, formatEuros } from '../../../shared/montants'
import { useAffaire } from '../../../shared/hooks/useAffaires'
import { LiensTelephone } from '../../../shared/components/LiensTelephone'
import { erreurPortable, sansPortable } from '../../../shared/telephones'
import { ecrireAvecReplis } from '../../../shared/repliColonnes'
import { useSousTraitants } from '../../../shared/hooks/useSousTraitants'
import { CarteSousTraitants } from './SousTraitants'
import { GARANTIES, lireTauxSaisi, libelleTva, libelleGarantie } from '../financier/situationsLogique'
import { useOuvertureRecherche, mettreEnEvidence } from '../../../shared/recherche/useOuvertureRecherche'
import { FenetreChoixLot } from '../../../shared/recherche/FenetreChoixLot'

// Bouton encadré des cartes du lot (« Modifier », « Changer ») : un simple
// lien vert passait inaperçu (demande de l'agence).
const STYLE_BOUTON_CADRE = {
  display: 'inline-flex', alignItems: 'center', gap: 5,
  padding: '4px 10px', borderRadius: 3,
  border: '0.5px solid #2A8A4E', backgroundColor: 'transparent',
  color: '#2A8A4E', fontSize: 11, cursor: 'pointer',
}

const LOT_SUGGESTIONS = [
  'Gros œuvre', 'Charpente - Couverture', 'Étanchéité', 'Façades',
  'Menuiseries extérieures', 'Cloisons - Doublages', 'Plomberie - Sanitaires',
  'Électricité CFO/CFA', 'Chauffage - Ventilation', 'Menuiseries intérieures',
  'Revêtements de sols', 'Peinture', 'VRD',
]

const FONCTION_SUGGESTIONS = [
  'Gérant', 'Conducteur de travaux', 'Chef de chantier',
  'Chargé d\'affaires', 'Commercial', 'Assistante',
]

function formatEuro(v) {
  if (!v && v !== 0) return null
  return formatEuros(v)
}

function fmtDate(d) {
  if (!d) return null
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

function getInitials(prenom, nom) {
  return [(prenom ?? '')[0], (nom ?? '')[0]].filter(Boolean).join('').toUpperCase()
}

// ─── Shared styles ────────────────────────────────────────────────────────────

const INPUT = {
  width: '100%', height: 38,
  padding: '0 12px',
  border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2,
  fontSize: 13, color: '#1F1B17', backgroundColor: '#FAFAF9',
  outline: 'none', boxSizing: 'border-box',
}

const LABEL = {
  display: 'block', fontSize: 11, fontWeight: 500,
  color: 'var(--jga-beige)', letterSpacing: '0.05em',
  textTransform: 'uppercase', marginBottom: 4,
}

const BTN_CANCEL = {
  padding: '8px 14px', borderRadius: 2,
  border: '0.5px solid rgba(0,0,0,0.15)', background: 'none',
  fontSize: 12, cursor: 'pointer', color: '#5E5854',
}

const BTN_GREEN = {
  padding: '8px 16px', borderRadius: 2,
  border: 'none', backgroundColor: '#2A8A4E', color: 'white',
  fontSize: 12, fontWeight: 500, cursor: 'pointer',
}

function Overlay({ children }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100,
    }}>
      {children}
    </div>
  )
}

function ModalHeader({ title, onClose }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
      <h2 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>{title}</h2>
      <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)', padding: 2 }}>
        <X size={18} />
      </button>
    </div>
  )
}

// ─── LotFormModal ─────────────────────────────────────────────────────────────
function LotFormModal({ lots, editingLot, onSave, onClose }) {
  const nextNumero = lots.length > 0 ? Math.max(...lots.map(l => l.numero)) + 1 : 1
  // Le numéro se saisit en texte : « 060 » garde son zéro (numeroLot)
  const [form, setForm] = useState({
    numero: editingLot ? numeroLot(editingLot) : String(nextNumero),
    nom: editingLot?.nom ?? '',
    // Un nouveau lot prend une couleur qu'aucun autre n'a encore
    couleur: couleurDuLot(editingLot) ?? couleurLibre(lots),
  })
  const [saving, setSaving] = useState(false)
  const numeroLu = lireNumeroSaisi(form.numero)
  const canSave = form.nom.trim() && numeroLu

  const handleSubmit = async () => {
    if (!canSave) return
    setSaving(true)
    await onSave({ ...numeroLu, nom: form.nom.trim(), couleur: form.couleur })
    setSaving(false)
  }

  return (
    <Overlay>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 28, width: '100%', maxWidth: 440 }}>
        <ModalHeader title={editingLot ? 'Modifier le lot' : 'Nouveau lot'} onClose={onClose} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={LABEL}>Numéro de lot</label>
            <input
              type="text" inputMode="numeric" placeholder="Ex : 02, 060"
              value={form.numero}
              onChange={e => setForm(f => ({ ...f, numero: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
              style={INPUT}
            />
          </div>
          <div>
            <label style={LABEL}>Nom du lot</label>
            <input
              list="lot-suggestions"
              value={form.nom}
              onChange={e => setForm(f => ({ ...f, nom: e.target.value }))}
              placeholder="Ex : Gros œuvre"
              style={INPUT}
            />
            <datalist id="lot-suggestions">
              {LOT_SUGGESTIONS.map(s => <option key={s} value={s} />)}
            </datalist>
          </div>
          <ChoixCouleurLot valeur={form.couleur} onChange={couleur => setForm(f => ({ ...f, couleur }))} />
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 24 }}>
          <button onClick={onClose} style={BTN_CANCEL}>Annuler</button>
          <button onClick={handleSubmit} disabled={!canSave || saving}
            style={{ ...BTN_GREEN, opacity: (!canSave || saving) ? 0.5 : 1 }}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </Overlay>
  )
}

// Couleur du lot : la même que dans le planning de chantier, et celle du
// fond de ses remarques dans les comptes rendus (demande de l'agence)
function ChoixCouleurLot({ valeur, onChange }) {
  const egale = (c) => String(c).toLowerCase() === String(valeur).toLowerCase()
  const personnalisee = !PALETTE_LOTS.some(egale)
  return (
    <div>
      <label style={LABEL}>Couleur du lot</label>
      <div role="radiogroup" aria-label="Couleur du lot" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {PALETTE_LOTS.map(c => (
          <button key={c} type="button" role="radio" aria-checked={egale(c)} aria-label={`Couleur ${c}`} onClick={() => onChange(c)} data-compact
            style={{
              width: 32, height: 32, minHeight: 32, minWidth: 32, borderRadius: 3, cursor: 'pointer', backgroundColor: c, padding: 0,
              border: egale(c) ? '2px solid #1F1B17' : '0.5px solid rgba(0,0,0,0.15)',
              boxShadow: egale(c) ? 'inset 0 0 0 2px white' : 'none',
            }} />
        ))}
        <label title="Autre couleur" style={{
          position: 'relative', width: 32, height: 32, borderRadius: 3, cursor: 'pointer', overflow: 'hidden',
          backgroundColor: personnalisee ? valeur : 'white',
          border: personnalisee ? '2px solid #1F1B17' : '0.5px dashed rgba(0,0,0,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, color: '#5E5854',
        }}>
          {!personnalisee && '+'}
          <input type="color" value={valeur} aria-label="Autre couleur" onChange={e => onChange(e.target.value)}
            style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%', height: '100%' }} />
        </label>
      </div>
      <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6 }}>
        Utilisée par le planning de chantier et pour le fond des remarques de ce lot dans les visites.
      </p>
    </div>
  )
}

// Pastille de la couleur du lot, devant son numéro
function PastilleLot({ lot, taille = 10 }) {
  const couleur = couleurDuLot(lot)
  if (!couleur) return null
  return <span aria-hidden="true" style={{ display: 'inline-block', width: taille, height: taille, borderRadius: 2, backgroundColor: couleur, marginRight: 6, verticalAlign: 'middle', flexShrink: 0 }} />
}

const NOUVELLE = '__nouvelle__'

const ETIQUETTE_MARCHE = { fontSize: 10, color: 'var(--jga-beige)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }

// ─── EntrepriseAssignModal ────────────────────────────────────────────────────
function EntrepriseAssignModal({ lot, entreprises, createEntreprise, onSave, onNouvellePersonne, onClose }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState('existing')
  const [search, setSearch] = useState('')
  const [selectedE, setSelectedE] = useState(
    lot.entreprise_id ? { id: lot.entreprise_id, raison_sociale: lot.raison_sociale } : null
  )
  const [newForm, setNewForm] = useState({
    raison_sociale: '', adresse: '', code_postal: '', ville: '', telephone: '', telephone_portable: '', email: '', siret: '',
  })
  // '' = aucun, NOUVELLE = créer la personne après l'attribution
  const [interlocuteurId, setInterlocuteurId] = useState(lot.interlocuteur_id ?? '')
  const [saving, setSaving] = useState(false)
  const [erreur, setErreur] = useState(null)

  // L'ancien représentant ne suit pas une autre entreprise
  const choisirEntreprise = (e) => {
    if (e.id !== selectedE?.id) setInterlocuteurId('')
    setSelectedE(e)
  }
  const personnes = ordonnerPersonnes(entreprises.find(e => e.id === selectedE?.id)?.interlocuteurs)

  const filtered = entreprises.filter(e =>
    !search ||
    e.raison_sociale?.toLowerCase().includes(search.toLowerCase()) ||
    e.ville?.toLowerCase().includes(search.toLowerCase())
  )


  const canSave = tab === 'existing' ? !!selectedE : !!newForm.raison_sociale.trim()

  const handleSubmit = async () => {
    if (!canSave) return
    setSaving(true)
    setErreur(null)
    let entreprise_id = selectedE?.id ?? null
    if (tab === 'new') {
      const { data, error } = await createEntreprise({ ...newForm, raison_sociale: newForm.raison_sociale.trim() })
      if (error) { setErreur(error.message ?? 'Création impossible.'); setSaving(false); return }
      entreprise_id = data?.id
    }
    if (!entreprise_id) { setSaving(false); return }
    const erreurAttribution = await onSave({
      entreprise_id,
      interlocuteur_id: tab === 'existing' && interlocuteurId && interlocuteurId !== NOUVELLE ? interlocuteurId : null,
    })
    if (erreurAttribution) {
      setErreur(erreurAttribution.message ?? 'Attribution impossible.')
      setSaving(false)
      return
    }
    if (tab === 'existing' && interlocuteurId === NOUVELLE) onNouvellePersonne?.()
    setSaving(false)
  }

  const tabBtn = (active) => ({
    flex: 1, padding: '7px 0', fontSize: 12, fontWeight: 500,
    border: 'none', cursor: 'pointer', borderRadius: 3,
    backgroundColor: active ? '#2A8A4E' : 'transparent',
    color: active ? 'white' : 'var(--jga-beige)',
  })

  return (
    <Overlay>
      <div style={{
        backgroundColor: 'white', borderRadius: 0, padding: 28,
        width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto',
      }}>
        <ModalHeader
          title={lot.entreprise_id ? "Changer l'entreprise" : 'Assigner une entreprise'}
          onClose={onClose}
        />

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 4, padding: 4, backgroundColor: '#FAF7F2', borderRadius: 2, marginBottom: 16 }}>
          <button style={tabBtn(tab === 'existing')} onClick={() => setTab('existing')}>
            Entreprise existante
          </button>
          <button style={tabBtn(tab === 'new')} onClick={() => setTab('new')}>
            Nouvelle entreprise
          </button>
        </div>

        {tab === 'existing' ? (
          <div>
            <div style={{ position: 'relative', marginBottom: 8 }}>
              <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--jga-beige)', pointerEvents: 'none' }} />
              <input
                placeholder="Rechercher par nom ou ville…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ ...INPUT, paddingLeft: 30 }}
              />
            </div>
            <button
              type="button"
              onClick={() => navigate('/carnet-adresses')}
              style={{ fontSize: 11, color: '#E8602C', background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 6px', textAlign: 'left' }}
            >
              Gérer le carnet d'adresses →
            </button>
            <div style={{ maxHeight: 188, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {filtered.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--jga-beige)', textAlign: 'center', padding: '12px 0' }}>
                  Aucune entreprise — créez-en une dans l'onglet suivant
                </p>
              ) : filtered.map(e => (
                <button
                  key={e.id}
                  onClick={() => choisirEntreprise(e)}
                  style={{
                    width: '100%', textAlign: 'left', padding: '8px 12px',
                    borderRadius: 2, border: 'none', cursor: 'pointer',
                    backgroundColor: selectedE?.id === e.id ? 'rgba(42,138,78,0.12)' : '#FAFAF9',
                    display: 'flex', alignItems: 'center', gap: 8,
                  }}
                >
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 500, color: '#1F1B17' }}>{e.raison_sociale}</span>
                  {e.ville && <span style={{ fontSize: 11, color: 'var(--jga-beige)' }}>{e.ville}</span>}
                  {selectedE?.id === e.id && <Check size={14} style={{ color: '#2A8A4E', flexShrink: 0 }} />}
                </button>
              ))}
            </div>
            {selectedE && (
              <div style={{ marginTop: 12 }}>
                <label style={LABEL}>Interlocuteur</label>
                <select value={interlocuteurId} onChange={e => setInterlocuteurId(e.target.value)} style={INPUT}>
                  <option value="">— Aucun —</option>
                  {interlocuteurId && interlocuteurId !== NOUVELLE && !personnes.some(p => p.id === interlocuteurId) && (
                    <option value={interlocuteurId}>(représentant actuel)</option>
                  )}
                  {personnes.map(p => <option key={p.id} value={p.id}>{libellePersonne(p)}</option>)}
                  <option value={NOUVELLE}>Nouvelle personne…</option>
                </select>
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={LABEL}>Raison sociale *</label>
              <input value={newForm.raison_sociale} onChange={e => setNewForm(f => ({ ...f, raison_sociale: e.target.value }))}
                placeholder="Nom de l'entreprise" style={INPUT} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={LABEL}>Adresse</label>
              <input value={newForm.adresse} onChange={e => setNewForm(f => ({ ...f, adresse: e.target.value }))} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Code postal</label>
              <input value={newForm.code_postal} onChange={e => setNewForm(f => ({ ...f, code_postal: e.target.value }))} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Ville</label>
              <input value={newForm.ville} onChange={e => setNewForm(f => ({ ...f, ville: e.target.value }))} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Téléphone fixe</label>
              <input type="tel" value={newForm.telephone} onChange={e => setNewForm(f => ({ ...f, telephone: e.target.value }))} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Téléphone portable</label>
              <input type="tel" value={newForm.telephone_portable} onChange={e => setNewForm(f => ({ ...f, telephone_portable: e.target.value }))} style={INPUT} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={LABEL}>Email</label>
              <input type="email" value={newForm.email} onChange={e => setNewForm(f => ({ ...f, email: e.target.value }))} style={INPUT} />
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={LABEL}>SIRET</label>
              <input value={newForm.siret} onChange={e => setNewForm(f => ({ ...f, siret: e.target.value }))} style={INPUT} />
            </div>
          </div>
        )}

        <p style={{ fontSize: 11, color: '#9C9591', marginTop: 14, lineHeight: 1.5 }}>
          Le marché du lot (montant, TVA, garantie) ne change pas avec l’entreprise : il se règle dans la carte « Marché du lot ».
        </p>

        {erreur && <p style={{ fontSize: 12, color: '#B8412C', marginTop: 12 }}>{erreur}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={BTN_CANCEL}>Annuler</button>
          <button onClick={handleSubmit} disabled={!canSave || saving}
            style={{ ...BTN_GREEN, opacity: !canSave || saving ? 0.5 : 1 }}>
            {saving ? 'Enregistrement…' : 'Assigner'}
          </button>
        </div>
      </div>
    </Overlay>
  )
}

// ─── MarcheModal ──────────────────────────────────────────────────────────────
// Le marché appartient au lot (demande de l'agence) : il se règle avant
// qu'une entreprise soit retenue et reste en place quand elle change.
function MarcheModal({ lot, tva = 1.2, onSave, onClose }) {
  const [marche, setMarche] = useState({
    montant_marche_ht: lot.montant_marche_ht ?? '',
    date_notification: lot.date_notification ?? '',
    observations: lot.observations ?? '',
    // TVA propre au lot, tapée en % ; vide = taux de l'affaire (migration 086)
    taux: lot.taux_tva != null ? String(Math.round((lot.taux_tva - 1) * 10000) / 100).replace('.', ',') : '',
    garantie: lot.garantie ?? 'retenue',
    retenue_pct: lot.retenue_pct ?? 5,
  })
  const [saving, setSaving] = useState(false)
  const [erreur, setErreur] = useState(null)
  const tauxLu = lireTauxSaisi(marche.taux)
  const tvaLot = tauxLu ?? tva
  // Avant la 086, ni TVA du lot ni garantie : on ne les propose pas
  const avec086 = lot.marche_086 !== false

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  }, [onClose])

  const handleSubmit = async () => {
    if (tauxLu === undefined) { setErreur('Taux de TVA illisible : tapez par exemple 10, 5,5 ou 20, ou laissez vide.'); return }
    setSaving(true)
    setErreur(null)
    const err = await onSave({
      montant_marche_ht: marche.montant_marche_ht !== '' ? Number(marche.montant_marche_ht) : null,
      // Le HT se saisit, le TTC suit au taux de TVA du lot (à défaut, de l'affaire)
      montant_marche_ttc: marche.montant_marche_ht !== '' ? ttcDe(marche.montant_marche_ht, tvaLot) : null,
      date_notification: marche.date_notification || null,
      observations: marche.observations || null,
      ...(avec086 ? {
        taux_tva: tauxLu,
        garantie: marche.garantie,
        retenue_pct: Number(String(marche.retenue_pct).replace(',', '.')) || 5,
      } : {}),
    })
    if (err) { setErreur(err.message ?? 'Enregistrement impossible.'); setSaving(false) }
  }

  return (
    <Overlay>
      <div style={{
        backgroundColor: 'white', borderRadius: 0, padding: 28,
        width: '100%', maxWidth: 520, maxHeight: '90vh', overflowY: 'auto',
      }}>
        <ModalHeader title={`Marché du lot ${numeroLot(lot)}`} onClose={onClose} />
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10, marginBottom: 10 }}>
          <div data-recherche="montant-lot">
            <label style={LABEL}>Montant HT (€)</label>
            <input type="number" step="0.01" value={marche.montant_marche_ht} autoFocus
              onChange={e => setMarche(f => ({ ...f, montant_marche_ht: e.target.value }))}
              placeholder="0" style={INPUT} />
            {marche.montant_marche_ht !== '' && ttcDe(marche.montant_marche_ht, tvaLot) != null && (
              <p style={{ margin: '4px 0 0', fontSize: 11, color: '#9C9591' }}>
                soit {formatEuro(ttcDe(marche.montant_marche_ht, tvaLot))} TTC (TVA {libelleTva(tvaLot)})
              </p>
            )}
          </div>
          <div>
            <label style={LABEL}>Date notification</label>
            <input type="date" value={marche.date_notification}
              onChange={e => setMarche(f => ({ ...f, date_notification: e.target.value }))} style={INPUT} />
          </div>
        </div>
        {avec086 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr 1fr', gap: 10, marginBottom: 10 }}>
            <div data-recherche="tva-lot">
              <label style={LABEL}>TVA du lot (%)</label>
              <input inputMode="decimal" value={marche.taux}
                onChange={e => setMarche(f => ({ ...f, taux: e.target.value }))}
                placeholder={`${libelleTva(tva).replace(' %', '')} (affaire)`}
                style={{ ...INPUT, borderColor: tauxLu === undefined ? '#B8412C' : undefined }} />
            </div>
            <div data-recherche="garantie-lot">
              <label style={LABEL}>Garantie financière</label>
              <select value={marche.garantie} onChange={e => setMarche(f => ({ ...f, garantie: e.target.value }))} style={INPUT}>
                {GARANTIES.map(g => <option key={g.code} value={g.code}>{g.libelle}</option>)}
              </select>
            </div>
            <div>
              <label style={LABEL}>Retenue (%)</label>
              <input inputMode="decimal" value={marche.retenue_pct} disabled={marche.garantie !== 'retenue'}
                onChange={e => setMarche(f => ({ ...f, retenue_pct: e.target.value }))} style={INPUT} />
            </div>
          </div>
        )}
        <div>
          <label style={LABEL}>Observations</label>
          <textarea value={marche.observations}
            onChange={e => setMarche(f => ({ ...f, observations: e.target.value }))}
            rows={2} style={{ ...INPUT, height: 'auto', padding: '8px 12px', resize: 'none' }} />
        </div>

        {erreur && <p style={{ fontSize: 12, color: '#B8412C', marginTop: 12 }}>{erreur}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button type="button" onClick={onClose} style={BTN_CANCEL}>Annuler</button>
          <button type="button" onClick={handleSubmit} disabled={saving}
            style={{ ...BTN_GREEN, opacity: saving ? 0.5 : 1 }}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </Overlay>
  )
}

// ─── InterlocuteurFormModal ───────────────────────────────────────────────────
function InterlocuteurFormModal({ lot, onSave, onClose }) {
  const isEdit = !!lot.interlocuteur_id
  const [form, setForm] = useState({
    prenom: lot.prenom ?? '',
    nom: lot.nom_contact ?? '',
    fonction: lot.fonction ?? '',
    telephone: lot.interlocuteur_tel ?? '',
    telephone_portable: lot.interlocuteur_portable ?? '',
    email: lot.interlocuteur_email ?? '',
  })
  const [saving, setSaving] = useState(false)
  const canSave = form.prenom.trim() && form.nom.trim()

  const handleSubmit = async () => {
    if (!canSave) return
    setSaving(true)
    await onSave(form, isEdit)
    setSaving(false)
  }

  return (
    <Overlay>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 28, width: '100%', maxWidth: 440 }}>
        <ModalHeader
          title={isEdit ? "Modifier l'interlocuteur" : 'Ajouter un interlocuteur'}
          onClose={onClose}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={LABEL}>Prénom *</label>
            <input value={form.prenom} onChange={e => setForm(f => ({ ...f, prenom: e.target.value }))} style={INPUT} />
          </div>
          <div>
            <label style={LABEL}>Nom *</label>
            <input value={form.nom} onChange={e => setForm(f => ({ ...f, nom: e.target.value }))} style={INPUT} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={LABEL}>Fonction</label>
            <input list="fonction-suggestions" value={form.fonction}
              onChange={e => setForm(f => ({ ...f, fonction: e.target.value }))}
              placeholder="Ex : Conducteur de travaux" style={INPUT} />
            <datalist id="fonction-suggestions">
              {FONCTION_SUGGESTIONS.map(s => <option key={s} value={s} />)}
            </datalist>
          </div>
          <div>
            <label style={LABEL}>Téléphone fixe</label>
            <input type="tel" value={form.telephone} onChange={e => setForm(f => ({ ...f, telephone: e.target.value }))} style={INPUT} />
          </div>
          <div>
            <label style={LABEL}>Téléphone portable</label>
            <input type="tel" value={form.telephone_portable} onChange={e => setForm(f => ({ ...f, telephone_portable: e.target.value }))} style={INPUT} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={LABEL}>Email</label>
            <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} style={INPUT} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={BTN_CANCEL}>Annuler</button>
          <button onClick={handleSubmit} disabled={!canSave || saving}
            style={{ ...BTN_GREEN, opacity: !canSave || saving ? 0.5 : 1 }}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </Overlay>
  )
}

// ─── LotCard ──────────────────────────────────────────────────────────────────
function LotCard({ lot, isSelected, menuOpen, onSelect, onOpenMenu, onEdit, onDelete }) {
  // Fond pâle de la couleur du lot (celle du planning et des remarques des
  // visites, demande de l'agence) ; le lot choisi, un peu plus soutenu et
  // cerné de sa couleur
  const couleur = couleurDuLot(lot)
  const fond = teintePale(couleur, isSelected ? 0.22 : 0.1)
  const bordure = isSelected ? `1.5px solid ${couleur ?? '#2A8A4E'}` : '0.5px solid rgba(0,0,0,0.08)'
  return (
    <div
      onClick={onSelect}
      style={{
        position: 'relative',
        backgroundColor: fond ?? (isSelected ? 'rgba(42,138,78,0.12)' : 'white'),
        borderRadius: 2,
        border: bordure,
        borderLeft: couleur ? `4px solid ${couleur}` : bordure,
        padding: '10px 12px', marginBottom: 6,
        cursor: 'pointer', transition: 'border-color 0.15s',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 4 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.06em' }}>
            Lot {numeroLot(lot)}
          </span>
          <p style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17', lineHeight: 1.3, marginTop: 1 }}>{lot.nom}</p>
        </div>
        {onOpenMenu && <button
          onClick={e => { e.stopPropagation(); onOpenMenu() }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)', padding: '2px 2px', flexShrink: 0, borderRadius: 3 }}
        >
          <MoreHorizontal size={14} />
        </button>}
      </div>

      {/* Le montant appartient au lot : affiché même sans entreprise (migration 087) */}
      <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        {lot.raison_sociale ? (
          <span style={{ fontSize: 12, color: '#5E5854', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {lot.raison_sociale}
          </span>
        ) : (
          <span style={{
            fontSize: 10, fontWeight: 500,
            backgroundColor: '#FEF3C7', color: '#92400E',
            borderRadius: 3, padding: '2px 8px', display: 'inline-block',
          }}>
            Non attribué
          </span>
        )}
        {lot.montant_marche_ht != null && (
          <span style={{ fontSize: 12, fontWeight: 500, color: '#2A8A4E', flexShrink: 0 }}>
            {formatEuro(lot.montant_marche_ht)} HT
          </span>
        )}
      </div>

      {menuOpen && (
        <div
          style={{
            position: 'absolute', top: 34, right: 8, zIndex: 20,
            backgroundColor: 'white', borderRadius: 2,
            border: '0.5px solid rgba(0,0,0,0.12)', minWidth: 160, overflow: 'hidden',
          }}
          onClick={e => e.stopPropagation()}
        >
          {[
            { label: 'Modifier le lot', color: '#1F1B17', hoverBg: '#FAF7F2', action: onEdit },
            { label: 'Supprimer le lot', color: '#B8412C', hoverBg: '#FFF5F5', action: onDelete },
          ].map(({ label, color, hoverBg, action }) => (
            <button
              key={label}
              onClick={e => { e.stopPropagation(); action() }}
              style={{ width: '100%', padding: '8px 14px', fontSize: 12, color, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = hoverBg}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Colonne gauche ───────────────────────────────────────────────────────────
function LotsSidebar({ lots, selectedLotId, menuLotId, onSelect, onOpenMenu, onAddLot, onEditLot, onDeleteLot }) {
  const totalHt = lots.reduce((sum, l) => sum + (l.montant_marche_ht ?? 0), 0)

  return (
    <div style={{
      width: 300, minWidth: 300, backgroundColor: 'white',
      borderRight: '0.5px solid rgba(0,0,0,0.08)',
      display: 'flex', flexDirection: 'column',
    }}>
      <div style={{ padding: '16px 16px 12px', borderBottom: '0.5px solid rgba(0,0,0,0.06)', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17' }}>Lots du chantier</span>
          {onAddLot && <button
            onClick={onAddLot}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '4px 10px', borderRadius: 3,
              border: '0.5px solid #2A8A4E', backgroundColor: 'transparent',
              color: '#2A8A4E', fontSize: 11, cursor: 'pointer',
            }}
          >
            <Plus size={11} /> Ajouter
          </button>}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {lots.length === 0 ? (
          <div style={{ textAlign: 'center', paddingTop: 40 }}>
            <IconeEntreprisesLots size={28} style={{ color: '#D1C9C4', marginBottom: 8 }} />
            <p style={{ fontSize: 12, color: 'var(--jga-beige)' }}>Aucun lot créé</p>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 3 }}>Ajoutez les lots du marché</p>
          </div>
        ) : lots.map(lot => (
          <LotCard
            key={lot.id}
            lot={lot}
            isSelected={selectedLotId === lot.id}
            menuOpen={menuLotId === lot.id}
            onSelect={() => onSelect(lot.id)}
            onOpenMenu={onOpenMenu ? () => onOpenMenu(lot.id) : undefined}
            onEdit={() => onEditLot(lot)}
            onDelete={() => onDeleteLot(lot.id)}
          />
        ))}
      </div>

      {lots.length > 0 && totalHt > 0 && (
        <div style={{ padding: '10px 16px', borderTop: '0.5px solid rgba(0,0,0,0.06)', backgroundColor: '#F9FBF6', flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: 'var(--jga-beige)' }}>Total marchés HT </span>
          <span style={{ fontSize: 13, fontWeight: 500, color: '#2A8A4E' }}>{formatEuro(totalHt)}</span>
        </div>
      )}
    </div>
  )
}

// ─── Colonne droite : détail ──────────────────────────────────────────────────
function InfoRow({ label, value, href }) {
  return (
    <div>
      <p style={{ fontSize: 10, fontWeight: 500, color: 'var(--jga-beige)', letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: 2 }}>
        {label}
      </p>
      {href ? (
        <a href={href} style={{ fontSize: 13, color: '#1F1B17', textDecoration: 'none' }}>{value ?? '—'}</a>
      ) : (
        <p style={{ fontSize: 13, fontWeight: value ? 500 : 400, color: value ? '#1F1B17' : 'var(--jga-beige)' }}>{value ?? '—'}</p>
      )}
    </div>
  )
}

function LotDetail({ lot, tva = 1.2, onEditLot, onEditMarche, onAssign, onEditInterlocuteur, children }) {
  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12, backgroundColor: '#FAF7F2' }}>
      {/* En-tête lot, liseré de la couleur du lot comme dans la liste */}
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 16, ...(couleurDuLot(lot) && { borderLeft: `4px solid ${couleurDuLot(lot)}` }) }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <div>
            <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 4 }}>
              <PastilleLot lot={lot} taille={11} />Lot {numeroLot(lot)}
            </p>
            <h2 style={{ fontSize: 18, fontWeight: 500, color: '#1F1B17' }}>{lot.nom}</h2>
          </div>
          {onEditLot && <button
            onClick={onEditLot}
            style={STYLE_BOUTON_CADRE}
          >
            <Pencil size={10} /> Modifier
          </button>}
        </div>
      </div>

      {/* Marché du lot : propre au lot, indépendant de l'entreprise retenue */}
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Marché du lot
          </p>
          {onEditMarche && (
            <button type="button" onClick={onEditMarche} style={STYLE_BOUTON_CADRE}>
              <Pencil size={10} /> Modifier
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px 16px', marginBottom: lot.observations ? 12 : 0 }}>
          <div>
            <p style={ETIQUETTE_MARCHE}>Montant HT</p>
            <p style={{ fontSize: 18, fontWeight: 500, color: lot.montant_marche_ht ? '#2A8A4E' : 'var(--jga-beige)' }}>
              {formatEuro(lot.montant_marche_ht) ?? '—'}
            </p>
          </div>
          <div>
            <p style={ETIQUETTE_MARCHE}>Montant TTC</p>
            <p style={{ fontSize: 14, color: '#5E5854' }}>{formatEuro(lot.montant_marche_ttc) ?? '—'}</p>
          </div>
          <div>
            <p style={ETIQUETTE_MARCHE}>Date notification</p>
            <p style={{ fontSize: 13, color: '#5E5854' }}>{fmtDate(lot.date_notification) ?? '—'}</p>
          </div>
          {lot.marche_086 !== false && <>
            <div>
              <p style={ETIQUETTE_MARCHE}>TVA</p>
              <p style={{ fontSize: 13, color: '#5E5854' }}>
                {libelleTva(lot.taux_tva ?? tva)}
                <span style={{ fontSize: 11, color: '#9C9591' }}>{lot.taux_tva != null ? ' (propre au lot)' : ' (taux de l’affaire)'}</span>
              </p>
            </div>
            <div style={{ gridColumn: 'span 2' }}>
              <p style={ETIQUETTE_MARCHE}>Garantie financière</p>
              <p style={{ fontSize: 13, color: '#5E5854' }}>{libelleGarantie(lot.garantie, lot.retenue_pct)}</p>
            </div>
          </>}
        </div>
        {lot.observations && (
          <p style={{ fontSize: 12, color: '#5E5854', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
            {lot.observations}
          </p>
        )}
      </div>

      {/* Entreprise */}
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Entreprise attributaire
          </p>
          {lot.entreprise_id && onAssign && (
            <button type="button" onClick={onAssign} style={STYLE_BOUTON_CADRE}>
              <ArrowLeftRight size={10} /> Changer
            </button>
          )}
        </div>

        {!lot.entreprise_id ? (
          <div style={{
            border: '1px dashed rgba(99,153,34,0.3)', borderRadius: 2,
            padding: '28px 16px', textAlign: 'center', backgroundColor: '#F9FBF6',
          }}>
            <IconeEntreprisesLots size={28} style={{ color: '#C5D9A8', marginBottom: 10 }} />
            <p style={{ fontSize: 13, color: '#5E5854', marginBottom: 14 }}>Aucune entreprise assignée à ce lot</p>
            {onAssign && <button
              onClick={onAssign}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '8px 16px', borderRadius: 2, border: 'none',
                backgroundColor: '#2A8A4E', color: 'white', fontSize: 12, fontWeight: 500, cursor: 'pointer',
              }}
            >
              <Plus size={13} /> Assigner une entreprise
            </button>}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 20px' }}>
              <InfoRow label="Raison sociale" value={lot.raison_sociale} />
              <InfoRow label="SIRET" value={lot.siret} />
              <InfoRow label="Adresse" value={[lot.adresse, lot.code_postal, lot.ville].filter(Boolean).join(', ') || null} />
              <InfoRow label="Téléphone" value={lot.entreprise_tel || lot.entreprise_portable
                ? <LiensTelephone fixe={lot.entreprise_tel} portable={lot.entreprise_portable} taille={12} couleurIcone="var(--jga-beige)" />
                : null} />
              <InfoRow label="Email" value={lot.entreprise_email} href={lot.entreprise_email ? `mailto:${lot.entreprise_email}` : null} />
          </div>
        )}
      </div>

      {/* Interlocuteur */}
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Interlocuteur
          </p>
          {lot.interlocuteur_id && onEditInterlocuteur && (
            <button type="button" onClick={onEditInterlocuteur} style={STYLE_BOUTON_CADRE}>
              <Pencil size={10} /> Modifier
            </button>
          )}
        </div>

        {!lot.entreprise_id ? (
          <p style={{ fontSize: 12, color: 'var(--jga-beige)', fontStyle: 'italic' }}>
            Assignez d'abord une entreprise
          </p>
        ) : !lot.interlocuteur_id ? (
          <div>
            <p style={{ fontSize: 12, color: '#5E5854', marginBottom: 10 }}>Aucun interlocuteur renseigné</p>
            {onEditInterlocuteur && <button
              onClick={onEditInterlocuteur}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '6px 12px', borderRadius: 2,
                border: '0.5px solid #2A8A4E', backgroundColor: 'transparent',
                color: '#2A8A4E', fontSize: 11, cursor: 'pointer',
              }}
            >
              <Plus size={11} /> Ajouter un interlocuteur
            </button>}
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div style={{
              width: 36, height: 36, borderRadius: '50%',
              backgroundColor: 'rgba(42,138,78,0.12)', color: '#2A8A4E',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 500, flexShrink: 0,
            }}>
              {getInitials(lot.prenom, lot.nom_contact)}
            </div>
            <div>
              <p style={{ fontSize: 14, fontWeight: 500, color: '#1F1B17', marginBottom: 1 }}>
                {lot.prenom} {lot.nom_contact}
              </p>
              {lot.fonction && (
                <p style={{ fontSize: 12, color: '#9C9591', marginBottom: 6 }}>{lot.fonction}</p>
              )}
              <div style={{ marginBottom: 2 }}>
                <LiensTelephone fixe={lot.interlocuteur_tel} portable={lot.interlocuteur_portable}
                  taille={12} couleurIcone="var(--jga-beige)" style={{ fontSize: 12, color: '#5E5854', gap: 5 }} />
              </div>
              {lot.interlocuteur_email && (
                <a href={`mailto:${lot.interlocuteur_email}`} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#5E5854', textDecoration: 'none' }}>
                  <Mail size={12} style={{ color: 'var(--jga-beige)' }} /> {lot.interlocuteur_email}
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {children}
    </div>
  )
}

// ─── Module principal ─────────────────────────────────────────────────────────
// En lecture seule (affaire dont on n'est pas collaborateur), le détail des
// lots se consulte, mais aucun bouton de modification n'est proposé.
export default function LotsEntreprisesModule({ lectureSeule = false }) {
  const { affaireId } = useParams()
  const { lots, loading, createLot, updateLot, deleteLot, assignerEntreprise, enregistrerMarche, refetch } = useLotsEntreprises(affaireId)
  const { entreprises, createEntreprise, refetch: refetchEntreprises } = useEntreprises()
  const sousTraitants = useSousTraitants(affaireId)
  // Taux de TVA de l'affaire : le TTC d'un marché se déduit de son HT
  const { affaire } = useAffaire(affaireId)

  const [selectedLotId, setSelectedLotId] = useState(null)
  const [lotFormOpen, setLotFormOpen] = useState(false)
  const [editingLot, setEditingLot] = useState(null)
  const [assignModalOpen, setAssignModalOpen] = useState(false)
  const [marcheModalOpen, setMarcheModalOpen] = useState(false)
  const [interlocuteurModalOpen, setInterlocuteurModalOpen] = useState(false)
  const [menuLotId, setMenuLotId] = useState(null)
  // Recherche du bandeau : un réglage d'un lot fait d'abord choisir le lot
  // ({ titre, suite: 'marche'|'entreprise'|'lot'|'sous-traitants', champ })
  const [choixLot, setChoixLot] = useState(null)

  useEffect(() => {
    if (!menuLotId) return
    const close = () => setMenuLotId(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [menuLotId])

  const selectedLot = lots.find(l => l.id === selectedLotId) ?? null

  const handleEditLot = (lot) => { setEditingLot(lot); setLotFormOpen(true); setMenuLotId(null) }

  const handleDeleteLot = async (lotId) => {
    setMenuLotId(null)
    if (!window.confirm('Supprimer ce lot ? Cette action est irréversible.')) return
    if (lotId === selectedLotId) setSelectedLotId(null)
    await deleteLot(lotId)
  }

  const handleLotSave = async (data) => {
    if (editingLot) await updateLot(editingLot.id, data)
    else await createLot(data)
    setLotFormOpen(false)
    setEditingLot(null)
  }

  const handleAssignSave = async (data) => {
    const res = await assignerEntreprise(selectedLotId, data)
    // En cas d'échec la fenêtre reste ouverte et montre le message
    if (res?.error) return res.error
    setAssignModalOpen(false)
    return null
  }

  const handleMarcheSave = async (data) => {
    const res = await enregistrerMarche(selectedLotId, data)
    if (res?.error) return res.error
    setMarcheModalOpen(false)
    return null
  }

  const handleInterlocuteurSave = async (formData, isEdit) => {
    const champs = {
      prenom: formData.prenom, nom: formData.nom, fonction: formData.fonction,
      telephone: formData.telephone, telephone_portable: formData.telephone_portable, email: formData.email,
    }
    // Sans la migration 076, le portable rejoint le fixe
    const replis = [[erreurPortable, sansPortable]]
    if (isEdit) {
      await ecrireAvecReplis((c) => supabase.from('interlocuteurs').update(c).eq('id', selectedLot.interlocuteur_id), champs, replis)
    } else {
      const { data: newI } = await ecrireAvecReplis((c) => supabase.from('interlocuteurs').insert(c).select().single(),
        { entreprise_id: selectedLot.entreprise_id, ...champs }, replis)
      if (newI) {
        await assignerEntreprise(selectedLotId, {
          entreprise_id: selectedLot.entreprise_id,
          interlocuteur_id: newI.id,
        })
      }
    }
    await Promise.all([refetch(), refetchEntreprises()])
    setInterlocuteurModalOpen(false)
  }

  const ouvrirPourLot = (demande, lot) => {
    setChoixLot(null)
    setSelectedLotId(lot.id)
    if (demande.suite === 'marche') setMarcheModalOpen(true)
    else if (demande.suite === 'entreprise') setAssignModalOpen(true)
    else if (demande.suite === 'lot') handleEditLot(lot)
    if (demande.champ) mettreEnEvidence(demande.champ)
  }
  const demanderLot = (demande, params) => {
    if (lectureSeule) return params
    // Un seul lot : pas de question
    if (lots.length === 1) ouvrirPourLot(demande, lots[0])
    else setChoixLot(demande)
    // Le champ sera mis en évidence une fois le lot choisi, pas avant
    return params
  }
  useOuvertureRecherche({
    'nouveau-lot': () => { if (!lectureSeule) { setEditingLot(null); setLotFormOpen(true) } },
    'marche-lot': ({ champ, params }) => demanderLot({ titre: 'Marché du lot (montant, TVA, garantie)', suite: 'marche', champ }, params),
    'entreprise-lot': ({ params }) => demanderLot({ titre: 'Entreprise attributaire', suite: 'entreprise' }, params),
    'lot': ({ params }) => demanderLot({ titre: 'Nom, numéro et couleur du lot', suite: 'lot' }, params),
    'sous-traitants': ({ params }) => demanderLot({ titre: 'Sous-traitants', suite: 'sous-traitants', champ: 'sous-traitants' }, params),
  }, { pret: !loading })

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{ borderColor: 'var(--jga-green-light)', borderTopColor: 'var(--jga-green)' }} />
      </div>
    )
  }

  return (
    <>
      <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
        <LotsSidebar
          lots={lots}
          selectedLotId={selectedLotId}
          menuLotId={menuLotId}
          onSelect={setSelectedLotId}
          onOpenMenu={lectureSeule ? undefined : setMenuLotId}
          onAddLot={lectureSeule ? undefined : () => { setEditingLot(null); setLotFormOpen(true) }}
          onEditLot={handleEditLot}
          onDeleteLot={handleDeleteLot}
        />

        <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {!selectedLot ? (
            <div style={{
              flex: 1, display: 'flex', flexDirection: 'column',
              alignItems: 'center', justifyContent: 'center',
              backgroundColor: '#FAF7F2', color: '#9C9591',
            }}>
              <IconeEntreprisesLots size={48} style={{ marginBottom: 12, opacity: 0.25 }} />
              <p style={{ fontSize: 13 }}>Sélectionnez un lot pour voir son détail</p>
            </div>
          ) : (
            <LotDetail
              lot={selectedLot}
              tva={tvaAffaire(affaire)}
              onEditLot={lectureSeule ? undefined : () => handleEditLot(selectedLot)}
              onEditMarche={lectureSeule ? undefined : () => setMarcheModalOpen(true)}
              onAssign={lectureSeule ? undefined : () => setAssignModalOpen(true)}
              onEditInterlocuteur={lectureSeule ? undefined : () => setInterlocuteurModalOpen(true)}
            >
              {sousTraitants.disponible && selectedLot.entreprise_id && (
                <div data-recherche="sous-traitants">
                <CarteSousTraitants
                  lotId={selectedLot.id}
                  sousTraitants={sousTraitants.liste}
                  entreprises={entreprises}
                  lectureSeule={lectureSeule}
                  onEnregistrer={sousTraitants.enregistrer}
                  onSupprimer={sousTraitants.supprimer}
                />
                </div>
              )}
            </LotDetail>
          )}
        </div>
      </div>

      {choixLot && (
        <FenetreChoixLot titre={choixLot.titre} lots={lots}
          onChoisir={(lot) => ouvrirPourLot(choixLot, lot)} onFermer={() => setChoixLot(null)} />
      )}

      {lotFormOpen && (
        <LotFormModal
          lots={lots}
          editingLot={editingLot}
          onSave={handleLotSave}
          onClose={() => { setLotFormOpen(false); setEditingLot(null) }}
        />
      )}

      {assignModalOpen && selectedLot && (
        <EntrepriseAssignModal
          lot={selectedLot}
          entreprises={entreprises}
          createEntreprise={createEntreprise}
          onSave={handleAssignSave}
          onNouvellePersonne={() => setInterlocuteurModalOpen(true)}
          onClose={() => setAssignModalOpen(false)}
        />
      )}

      {marcheModalOpen && selectedLot && (
        <MarcheModal
          lot={selectedLot}
          tva={tvaAffaire(affaire)}
          onSave={handleMarcheSave}
          onClose={() => setMarcheModalOpen(false)}
        />
      )}

      {interlocuteurModalOpen && selectedLot && (
        <InterlocuteurFormModal
          lot={selectedLot}
          onSave={handleInterlocuteurSave}
          onClose={() => setInterlocuteurModalOpen(false)}
        />
      )}
    </>
  )
}
