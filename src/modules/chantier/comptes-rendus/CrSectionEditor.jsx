import { useState, useMemo, createContext, useContext } from 'react'
import { estPartieRemarques, groupesDestinataires, numerosParties, champsDestinataire as versChamps, remarquesInvitees, groupesDuFiltre, aussiPour, fondRemarque, couleurGroupe } from './remarquesLogique'
import { PartieVieChantier } from './VieChantier'
import { creerRemarqueAdressee, champsModification, champsDepot } from './rangerRemarque'
import { PanneauRemarque, PanneauSuite } from './PanneauxVisite'
import { EtiquetteProposition, ExtraitProposition, BoutonsProposition } from './enregistrement/Proposition'
import { styleProposition } from './enregistrement/styleProposition'
import { useGlisserRemarque } from './useGlisserRemarque'
import { PoigneeGlisser, BandeDepot } from './GlisserRemarque'
import { peutGlisser } from './glisserLogique'
import { PhotosContexte } from './usePhotosRemarque'
import {
  Plus, Pencil, ChevronDown, ChevronUp, ChevronRight, X, GripVertical, MessageSquarePlus,
  ToggleLeft, ToggleRight, Search, History, CheckSquare, MapPin, UserPen,
} from 'lucide-react'
import { IconeFtm, IconeSuite } from '../../../shared/icones/IconesAffaire'
import { CATEGORIE_META } from '../../../shared/hooks/useAffaireInterlocuteurs'
import {
  dateDuJour, STATUTS, FAMILLES_STATUT, STATUT_PAR_DEFAUT, statutNormalise, infosStatut,
  estEnRetard, historiqueRemarque, passeFiltre, FILTRE_VIDE, filtreActif, libelleZone,
  peutModifierRemarque, peutOrganiser, auteurExterieur,
  miseEnForme, champsMiseEnForme, COULEUR_SURLIGNE,
} from './crLogique'
import { useCr } from './CrContexte'
import { ftmDeRemarque, resumeFtm } from '../ftm/lienFtm'
import { BoutonSupprimer } from './BoutonSupprimer'
import { BoutonPhoto, PhotosDeRemarque } from './PhotosRemarque'
import { styleAction, TAILLE_ICONE_ACTION } from './styleActions'
import { usePhotosRemarque } from './usePhotosRemarque'
import { usePlansCr } from './PlansContexte'
import { numeroLot, libelleNumeroLot } from '../../../shared/lots/numeroLot'

// État propre à l'éditeur, partagé jusqu'aux lignes de remarque : sélection
// multiple, historique et date de référence des retards.
const EditeurContexte = createContext({
  modeSelection: false, selection: new Set(), basculerSelection: () => {},
  historiqueDe: () => [], dateReference: null,
  ftms: [], ouvrirFtm: () => {},
  demarrerGlisser: null,
  sections: [], filtreDestinataire: '',
})

// ─── Utilitaires ──────────────────────────────────────────────────────────────

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX']
function nextRoman(sections) {
  const nums = sections.map(s => ROMAN.indexOf(s.numero_romain)).filter(n => n > 0)
  const max = nums.length ? Math.max(...nums) : 0
  return ROMAN[max + 1] ?? String(max + 1)
}


const PAR_CODE = new Map(STATUTS.map(st => [st.code, st]))

function fmtJour(d, options = { day: '2-digit', month: '2-digit', year: 'numeric' }) {
  return d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', options) : null
}

const LABEL = {
  display: 'block', fontSize: 11, fontWeight: 500,
  textTransform: 'uppercase', letterSpacing: '0.05em', color: '#9C9591', marginBottom: 3,
}
const INPUT = {
  width: '100%', height: 34, padding: '0 10px', borderRadius: 2, fontSize: 13,
  border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: 'white', outline: 'none',
  boxSizing: 'border-box', color: '#1F1B17',
}
function focusOn(e)  { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(224,90,30,0.07)' }
function focusOff(e) { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }

// ─── Statuts ──────────────────────────────────────────────────────────────────

// Choix du statut dans le formulaire : boutons plutôt que liste, lisibles et
// assez grands pour le doigt.
function ChoixStatut({ valeur, onChange }) {
  return (
    <div role="radiogroup" aria-label="Statut" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {STATUTS.map(st => {
        const actif = valeur === st.code
        return (
          <button
            key={st.code} type="button" role="radio" aria-checked={actif}
            onClick={() => onChange(st.code)}
            style={{
              padding: '5px 10px', borderRadius: 3, fontSize: 12, cursor: 'pointer',
              border: `0.5px solid ${actif ? st.couleur : 'rgba(0,0,0,0.12)'}`,
              background: actif ? st.couleur : 'white',
              color: actif ? 'white' : st.couleur, fontWeight: actif ? 500 : 400,
            }}
          >
            {st.libelle}
          </button>
        )
      })}
    </div>
  )
}

// Badge de statut d'une ligne : un menu déroulant tant que le compte rendu est
// modifiable, pour changer le statut sans ouvrir le formulaire.
function BadgeStatut({ rem, onChange }) {
  const { lectureSeule } = useCr()
  const st = infosStatut(rem)
  const style = {
    fontSize: 10, fontWeight: 500, color: st.couleur, backgroundColor: st.fond,
    borderRadius: 3, padding: '2px 6px', border: 'none', whiteSpace: 'nowrap',
  }
  if (lectureSeule || !onChange) return <span style={style}>{st.libelle}</span>
  return (
    <select
      value={st.code}
      title="Changer le statut"
      aria-label="Statut"
      onChange={e => onChange(e.target.value)}
      style={{ ...style, cursor: 'pointer', appearance: 'none', WebkitAppearance: 'none', outline: 'none', fontFamily: 'inherit' }}
    >
      {FAMILLES_STATUT.map(f => (
        <optgroup key={f.id} label={f.libelle}>
          {STATUTS.filter(x => x.famille === f.id).map(x => <option key={x.code} value={x.code}>{x.libelle}</option>)}
        </optgroup>
      ))}
    </select>
  )
}

// Changement de statut : la clôture est envoyée avec, pour rester juste même
// avant la migration 038 (qui la déduit en base).
function changementStatut(code) {
  return { statut: code, est_clos: PAR_CODE.get(code).clos }
}

// Libellé affiché d'un destinataire disparu (lot ou interlocuteur supprimé) :
// la remarque garde la copie enregistrée par la base.
function destinataireIntrouvable(rem, lots, interlocuteurs) {
  if (rem.lot_id) return !(lots ?? []).some(l => l.id === rem.lot_id)
  if (rem.interlocuteur_id) return !(interlocuteurs ?? []).some(i => i.id === rem.interlocuteur_id)
  return !!rem.copie_destinataire
}

// ─── Formulaire de remarque ────────────────────────────────────────────────────
// Évolution 1: 'general' → aucune attribution, 'interlocuteurs' → sélect combiné

function RemarqueForm({ initial, crDate, lots, interlocuteurs, zones = [], sectionType, onSave, onCancel, onDelete }) {
  const today = crDate ?? dateDuJour()
  const { miseEnForme: formeDisponible } = useCr()
  // Une remarque créée maintenant est nouvelle dans cette visite (▶) ; la
  // reprise dans la visite suivante retire le repère.
  const [form, setForm] = useState(() => ({
    date_note: today, description: '',
    statut: STATUT_PAR_DEFAUT, date_echeance: '',
    gras: false, italique: false, surligne: false, est_nouveau: true,
    lot_id: '', interlocuteur_id: '', zone_id: '',
    ...(initial ? {
      date_note:        initial.date_note ?? today,
      description:      initial.description ?? '',
      statut:           statutNormalise(initial),
      date_echeance:    initial.date_echeance ?? '',
      ...miseEnForme(initial),
      est_nouveau:      !!initial.est_nouveau,
      lot_id:           initial.lot_id ?? '',
      interlocuteur_id: initial.interlocuteur_id ?? '',
      zone_id:          initial.zone_id ?? '',
    } : {}),
  }))
  const [saving, setSaving]     = useState(false)

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  // Valeur combinée lots + interlocuteurs (sections 'interlocuteurs' uniquement)
  const destinataireVal = form.lot_id
    ? `lot:${form.lot_id}`
    : form.interlocuteur_id
    ? `interlo:${form.interlocuteur_id}`
    : ''

  const setDestinataire = (val) => {
    if (!val) {
      setForm(f => ({ ...f, lot_id: '', interlocuteur_id: '' }))
    } else if (val.startsWith('lot:')) {
      setForm(f => ({ ...f, lot_id: val.slice(4), interlocuteur_id: '' }))
    } else {
      setForm(f => ({ ...f, interlocuteur_id: val.slice(8), lot_id: '' }))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!form.description?.trim()) return
    setSaving(true)
    try {
      await onSave({
        date_note:        form.date_note || null,
        description:      form.description,
        ...changementStatut(form.statut),
        date_echeance:    form.date_echeance || null,
        ...champsMiseEnForme(form, formeDisponible),
        est_nouveau:      !!form.est_nouveau,
        lot_id:           sectionType === 'general' ? null : (form.lot_id || null),
        interlocuteur_id: sectionType === 'general' ? null : (form.interlocuteur_id || null),
        ...(zones.length > 0 && { zone_id: form.zone_id || null }),
      })
    } catch (err) { console.error(err) }
    setSaving(false)
  }

  return (
    <form onSubmit={handleSubmit} style={{ backgroundColor: '#FAFAF9', borderRadius: 2, padding: '12px 14px', border: '0.5px solid rgba(0,0,0,0.08)', marginBottom: 6 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

        {/* Destinataire combiné (sections interlocuteurs uniquement) */}
        {sectionType === 'interlocuteurs' && (
          <div>
            <label style={{ ...LABEL, color: '#1B3A5C' }}>Destinataire</label>
            <select
              value={destinataireVal}
              onChange={e => setDestinataire(e.target.value)}
              style={{ ...INPUT, cursor: 'pointer' }}
              onFocus={focusOn} onBlur={focusOff}
            >
              <option value="">— Aucun destinataire —</option>
              {(lots ?? []).length > 0 && (
                <optgroup label="Lots / Entreprises">
                  {lots.map(l => (
                    <option key={l.id} value={`lot:${l.id}`}>
                      {libelleNumeroLot(l)}
                    </option>
                  ))}
                </optgroup>
              )}
              {(interlocuteurs ?? []).length > 0 && (
                <optgroup label="Interlocuteurs">
                  {interlocuteurs.map(i => {
                    const meta = CATEGORIE_META[i.categorie]
                    const name = [i.prenom, i.nom].filter(Boolean).join(' ') || i.organisation || '—'
                    return (
                      <option key={i.id} value={`interlo:${i.id}`}>
                        [{meta?.label ?? i.categorie}] {name}{i.organisation ? ` — ${i.organisation}` : ''}
                      </option>
                    )
                  })}
                </optgroup>
              )}
            </select>
          </div>
        )}

        {zones.length > 0 && (
          <div>
            <label style={LABEL} htmlFor="remarque-zone">Zone</label>
            <select id="remarque-zone" value={form.zone_id ?? ''} onChange={e => set('zone_id', e.target.value)} style={{ ...INPUT, cursor: 'pointer' }} onFocus={focusOn} onBlur={focusOff}>
              <option value="">— Sans zone —</option>
              {zones.map(z => <option key={z.id} value={z.id}>{z.nom}</option>)}
            </select>
          </div>
        )}

        {/* Date + Échéance */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <div>
            <label style={LABEL}>Date</label>
            <input type="date" value={form.date_note ?? ''} onChange={e => set('date_note', e.target.value)} style={INPUT} onFocus={focusOn} onBlur={focusOff} />
          </div>
          <div>
            <label style={LABEL}>Pour le</label>
            <input type="date" value={form.date_echeance ?? ''} onChange={e => set('date_echeance', e.target.value)} style={INPUT} onFocus={focusOn} onBlur={focusOff} />
          </div>
        </div>

        {/* Description */}
        <div>
          <label style={LABEL}>Description *</label>
          <textarea
            value={form.description ?? ''} onChange={e => set('description', e.target.value)}
            placeholder="Remarque, observation, action à mener…"
            required rows={3}
            style={{ width: '100%', padding: '8px 10px', borderRadius: 2, fontSize: 13, border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: 'white', outline: 'none', boxSizing: 'border-box', color: '#1F1B17', resize: 'vertical', minHeight: 72 }}
            onFocus={focusOn} onBlur={focusOff}
          />
        </div>

        {/* Statut : il décide seul du report à la visite suivante */}
        <div>
          <label style={LABEL}>Statut</label>
          <ChoixStatut valeur={form.statut} onChange={v => set('statut', v)} />
        </div>

        {/* Options */}
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {[
            { key: 'est_nouveau', label: '▶ Nouveau' },
            { key: 'gras', label: 'Gras' },
            ...(formeDisponible ? [{ key: 'italique', label: 'Italique' }, { key: 'surligne', label: 'Surligné' }] : []),
          ].map(opt => (
            <label key={opt.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', userSelect: 'none' }}>
              <input type="checkbox" checked={!!form[opt.key]} onChange={e => set(opt.key, e.target.checked)} style={{ cursor: 'pointer', accentColor: '#E8602C' }} />
              {opt.label}
            </label>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12, alignItems: 'center' }}>
        {onDelete && (
          <BoutonSupprimer libelle onConfirm={onDelete} style={{ marginRight: 'auto' }} />
        )}
        <button type="button" onClick={onCancel} style={{ padding: '5px 10px', borderRadius: 2, fontSize: 12, cursor: 'pointer', border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151' }}>Annuler</button>
        <button type="submit" disabled={saving || !form.description?.trim()}
          style={{ padding: '5px 12px', borderRadius: 2, fontSize: 12, fontWeight: 500, border: 'none', backgroundColor: '#2A8A4E', color: 'white', cursor: 'pointer', opacity: (saving || !form.description?.trim()) ? 0.6 : 1 }}
        >{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </form>
  )
}

// ─── Badge d'attribution ──────────────────────────────────────────────────────
// Évolution 1: masqué pour les sections 'general'

function AttrBadge({ rem: remarque, lots, interlocuteurs, sectionType }) {
  if (sectionType === 'general') return null
  // Sous un groupe, le destinataire qui l'y a placée (migration 096)
  const rem = remarque._par ? { ...remarque, ...versChamps(remarque._par) } : remarque
  // Partie VII : la remarque est déjà sous le titre de son lot
  if (sectionType === 'entreprises' && rem.lot_id && !destinataireIntrouvable(rem, lots, interlocuteurs)) return null
  if (destinataireIntrouvable(rem, lots, interlocuteurs)) {
    if (!rem.copie_destinataire) return null
    return (
      <span title="Fiche supprimée depuis" style={{ fontSize: 10, background: '#F1EFE8', color: '#5E5854', borderRadius: 3, padding: '1px 6px', marginLeft: 6, whiteSpace: 'nowrap' }}>
        {rem.copie_destinataire}
      </span>
    )
  }
  if (rem.lot_id) {
    const lot = (lots ?? []).find(l => l.id === rem.lot_id)
    if (!lot) return null
    return (
      <span style={{ fontSize: 10, background: 'rgba(42,138,78,0.12)', color: '#2A8A4E', borderRadius: 3, padding: '1px 6px', marginLeft: 6, whiteSpace: 'nowrap' }}>
        {numeroLot(lot) ? `Lot ${numeroLot(lot)}` : lot.nom}
      </span>
    )
  }
  if (rem.interlocuteur_id) {
    const i = (interlocuteurs ?? []).find(x => x.id === rem.interlocuteur_id)
    if (!i) return null
    const name = [i.prenom, i.nom].filter(Boolean).join(' ') || i.organisation || '—'
    return (
      <span style={{ fontSize: 10, background: 'rgba(232,96,44,0.10)', color: '#993C1D', borderRadius: 3, padding: '1px 6px', marginLeft: 6, whiteSpace: 'nowrap' }}>
        {name}
      </span>
    )
  }
  return null
}

// ─── Sous-remarque (fil de suivi) ─────────────────────────────────────────────
// Évolution 4

function SousRemarqueRow({ sr, onDelete, onStatut, onEdit }) {
  const acces = useCr()
  const lectureSeule = !peutModifierRemarque(sr, acces)
  const st = infosStatut(sr)
  // Une suite a ses propres photos, comme une remarque
  const photos = usePhotosRemarque(sr)
  // Correction sur place d'une suite déjà écrite
  const [edition, setEdition] = useState(null) // { description, date_echeance }
  const [enregistrement, setEnregistrement] = useState(false)
  const enregistrer = async () => {
    const description = edition.description.trim()
    if (!description) return
    setEnregistrement(true)
    try {
      await onEdit(sr.id, { description, date_echeance: edition.date_echeance || null })
      setEdition(null)
    } catch { /* signalé dans le bandeau */ }
    setEnregistrement(false)
  }
  const fmtD = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : '—'
  // Suite proposée par l'IA (migration 058)
  if (sr.a_valider) return (
    <div style={{ ...styleProposition, padding: '6px 8px', margin: '4px 0', display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 12 }}>
        <EtiquetteProposition petite />
        <span style={{ flex: 1, color: '#374151' }}>{sr.description}</span>
        <span style={{ fontSize: 11, fontWeight: 600, color: st.couleur }}>{st.libelle}{sr.ia_clore_origine ? ' · clôt la remarque' : ''}</span>
      </div>
      <ExtraitProposition rem={sr} petit />
      {!lectureSeule && <BoutonsProposition rem={sr} petit ops={{ updateRemarque: onEdit, deleteRemarque: onDelete }} />}
    </div>
  )
  if (edition) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '6px 0', borderBottom: '0.5px solid rgba(0,0,0,0.05)' }}>
      <textarea autoFocus value={edition.description} rows={2} aria-label="Texte de la suite"
        onChange={e => setEdition(x => ({ ...x, description: e.target.value }))}
        onKeyDown={e => { if (e.key === 'Escape') setEdition(null); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) enregistrer() }}
        style={{ width: '100%', fontSize: 12, padding: '6px 8px', border: '0.5px solid rgba(0,0,0,0.2)', borderRadius: 3, resize: 'vertical', fontFamily: 'inherit', boxSizing: 'border-box' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11, color: '#5E5854' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          Pour le
          <input type="date" value={edition.date_echeance} data-compact onChange={e => setEdition(x => ({ ...x, date_echeance: e.target.value }))}
            style={{ fontSize: 11, padding: '2px 4px', border: '0.5px solid rgba(0,0,0,0.2)', borderRadius: 3, minHeight: 0 }} />
        </label>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={() => setEdition(null)} disabled={enregistrement}
          style={{ fontSize: 11, padding: '3px 10px', border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 3, background: 'white', cursor: 'pointer' }}>Annuler</button>
        <button type="button" onClick={enregistrer} disabled={enregistrement || !edition.description.trim()}
          style={{ fontSize: 11, fontWeight: 600, padding: '3px 10px', border: 'none', borderRadius: 3, background: '#E8602C', color: 'white', cursor: 'pointer', opacity: enregistrement || !edition.description.trim() ? 0.6 : 1 }}>
          {enregistrement ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </div>
    </div>
  )
  return (
    <div style={{ borderBottom: '0.5px solid rgba(0,0,0,0.05)' }}>
    <div className="sous-remarque-row" style={{ display: 'flex', gap: 8, padding: '4px 0', alignItems: 'flex-start' }}>
      {sr.est_nouveau && <span style={{ color: '#E8602C', fontSize: 10, flexShrink: 0, marginTop: 2 }}>▶</span>}
      <span style={{ color: '#9C9591', fontSize: 11, fontFamily: "'JetBrains Mono', monospace", minWidth: 40, flexShrink: 0, marginTop: 1 }}>
        {fmtD(sr.date_note)}
      </span>
      <span style={{ flex: 1, fontSize: 12, textDecoration: st.clos ? 'line-through' : 'none', color: st.clos ? '#9CA3AF' : '#374151' }}>
        {sr.description}
        {sr.date_echeance && <span style={{ marginLeft: 6, fontSize: 11, color: '#5E5854' }}>· pour le {fmtD(sr.date_echeance)}</span>}
      </span>
      {/* Une suite a son propre statut (migration 054) */}
      {lectureSeule ? (
        <span style={{ fontSize: 11, fontWeight: 500, color: st.couleur, flexShrink: 0 }}>{st.libelle}</span>
      ) : (
        <select value={st.code} onChange={e => onStatut(sr.id, e.target.value)} aria-label="Statut de la suite" data-compact
          style={{ fontSize: 11, fontWeight: 500, color: st.couleur, background: st.fond, border: 'none', borderRadius: 3, padding: '1px 4px', cursor: 'pointer', flexShrink: 0, minHeight: 0 }}>
          {STATUTS.map(x => <option key={x.code} value={x.code}>{x.libelle}</option>)}
        </select>
      )}
      {!lectureSeule && (
        <div className="sous-remarque-actions" style={{ display: 'flex', gap: 4, opacity: 0, transition: 'opacity 0.15s', flexShrink: 0 }}>
          <button type="button" className="jga-action" data-compact onClick={() => setEdition({ description: sr.description ?? '', date_echeance: sr.date_echeance ?? '' })}
            aria-label="Modifier cette suite" title="Modifier cette suite"
            style={{ ...styleAction({ hauteur: 28 }), padding: 0 }}>
            <Pencil size={14} />
          </button>
          <BoutonPhoto ctl={photos} hauteur={28} />
          <BoutonSupprimer taille={14} onConfirm={() => onDelete(sr.id)} style={{ ...styleAction({ hauteur: 28 }), padding: '0 7px' }} />
        </div>
      )}
    </div>
    <div style={{ paddingLeft: 48 }}><PhotosDeRemarque ctl={photos} /></div>
    </div>
  )
}

function SousRemarqueForm({ crDate, onSave, onCancel }) {
  const today = crDate ?? dateDuJour()
  const [date, setDate]               = useState(today)
  const [description, setDescription] = useState('')
  const [saving, setSaving]           = useState(false)

  return (
    <div style={{ marginLeft: 24, marginTop: 4, borderLeft: '2px solid #E9E2D6', paddingLeft: 12, paddingBottom: 6 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <input type="date" value={date} onChange={e => setDate(e.target.value)}
          style={{ ...INPUT, width: 140, height: 30, fontSize: 11 }} onFocus={focusOn} onBlur={focusOff} />
        <textarea
          value={description} onChange={e => setDescription(e.target.value)}
          placeholder="Suivi…" autoFocus rows={2}
          style={{ flex: 1, minWidth: 180, padding: '5px 8px', borderRadius: 2, fontSize: 12, border: '0.5px solid rgba(0,0,0,0.12)', outline: 'none', boxSizing: 'border-box', color: '#1F1B17', resize: 'vertical', minHeight: 50 }}
          onFocus={focusOn} onBlur={focusOff}
        />
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
        <button type="button" onClick={onCancel}
          style={{ padding: '3px 10px', borderRadius: 2, fontSize: 11, cursor: 'pointer', border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151' }}>
          Annuler
        </button>
        <button type="button"
          onClick={async () => {
            if (!description.trim()) return
            setSaving(true)
            try {
              await onSave({ date_note: date || null, description: description.trim(), est_nouveau: true, est_clos: false, est_important: false })
            } catch (err) { console.error(err) }
            setSaving(false)
          }}
          disabled={saving || !description.trim()}
          style={{ padding: '3px 12px', borderRadius: 2, fontSize: 11, fontWeight: 500, border: 'none', backgroundColor: '#E8602C', color: 'white', cursor: 'pointer', opacity: (saving || !description.trim()) ? 0.6 : 1 }}
        >{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </div>
  )
}

// ─── Affichage d'une remarque ──────────────────────────────────────────────────
// Évolution 4: sous_remarques + bouton "+ Suivi"

/**
 * @param onOuvrirSuite parties VI / VII : toucher le texte ou « + Suite » ouvre
 *   le panneau des suites (le même qu'en visite)
 * @param onModifier parties VI / VII : le crayon ouvre le panneau de saisie,
 *   qui sait changer de destinataire et donc de partie
 */
function RemarqueRow({ rem, idx, total, crDate, lots, interlocuteurs, zones, sectionType, onEdit, onDelete, onReorder, onAddSousRemarque, onOuvrirSuite, onModifier, noReorder, hidden }) {
  const [editOpen, setEditOpen]       = useState(false)
  const [addingSuivi, setAddingSuivi] = useState(false)
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false)
  const acces = useCr()
  // Un intervenant extérieur ne touche qu'à ses propres remarques
  const lectureSeule = !peutModifierRemarque(rem, acces)
  const signature = auteurExterieur(rem, acces.profils)
  const { modeSelection, selection, basculerSelection, historiqueDe, dateReference, ftms, ouvrirFtm, demarrerGlisser } = useContext(EditeurContexte)
  const fmtD = (d) => fmtJour(d)
  const statut = infosStatut(rem)
  const enRetard = estEnRetard(rem, dateReference)
  const etapes = historiqueDe(rem)
  const zoneLibelle = libelleZone(rem, zones)
  const ftm = ftmDeRemarque(ftms, rem)
  const photos = usePhotosRemarque(rem)
  const plansCr = usePlansCr()
  const pastille = plansCr.pastilles.find(p => p.remarque_id === rem.id)
  const planPastille = pastille && plansCr.plans.find(p => p.id === pastille.plan_id)

  let descStyle = { fontSize: 13, color: '#1F1B17', lineHeight: 1.5 }
  if (statut.clos) descStyle = { ...descStyle, textDecoration: 'line-through', color: '#9CA3AF' }
  const forme = miseEnForme(rem)
  if (forme.gras) descStyle = { ...descStyle, fontWeight: 700 }
  if (forme.italique) descStyle = { ...descStyle, fontStyle: 'italic' }
  if (forme.surligne && !statut.clos) descStyle = { ...descStyle, background: COULEUR_SURLIGNE, padding: '0 3px' }

  const sousSousRems = rem.sous_remarques ?? []
  const proposee = !!rem.a_valider
  const aussi = aussiPour(rem, { lots, interlocuteurs })
  // Fond pâle de la couleur du lot (celle du planning de chantier)
  const fond = fondRemarque(rem, lots ?? [])
  const modifier = () => (onModifier ? onModifier(rem) : setEditOpen(true))

  if (editOpen && !lectureSeule) return (
    <div style={{ marginBottom: 4 }}>
      <RemarqueForm
        initial={{ ...rem }}
        crDate={crDate}
        lots={lots}
        interlocuteurs={interlocuteurs}
        zones={zones}
        sectionType={sectionType}
        // Modifier une proposition de l'IA vaut validation
        onSave={async (data) => { await onEdit(rem.id, rem.a_valider ? { ...data, a_valider: false } : data); setEditOpen(false) }}
        onCancel={() => setEditOpen(false)}
        onDelete={async () => { await onDelete(rem.id); setEditOpen(false) }}
      />
      {sousSousRems.length > 0 && (
        <div style={{ marginLeft: 24, borderLeft: '2px solid #E9E2D6', paddingLeft: 12, marginBottom: 4 }}>
          {sousSousRems.map(sr => (
            <SousRemarqueRow key={sr.id} sr={sr}
              onDelete={onDelete} onEdit={onEdit}
              onStatut={(id, code) => onEdit(id, changementStatut(code)).catch(() => {})}
            />
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div id={`cr-remarque-${rem.id}`} style={{ display: hidden ? 'none' : 'block', marginBottom: 4, scrollMarginTop: 120 }}>
      <div style={{
        display: 'flex', gap: 8, padding: '8px 10px', borderRadius: 2,
        backgroundColor: selection.has(rem.id) ? 'rgba(232,96,44,0.06)' : fond ?? 'white',
        border: `0.5px solid ${selection.has(rem.id) ? 'rgba(232,96,44,0.45)' : 'rgba(0,0,0,0.06)'}`,
        ...(proposee ? styleProposition : {}),
      }}>
        {modeSelection && !lectureSeule && (
          <input
            type="checkbox" aria-label={`Sélectionner la remarque ${rem.numero ?? ''}`}
            checked={selection.has(rem.id)} onChange={() => basculerSelection(rem.id)}
            style={{ width: 18, height: 18, marginTop: 2, flexShrink: 0, cursor: 'pointer', accentColor: '#E8602C' }}
          />
        )}
        {/* Parties VI / VII : glisser vers un autre destinataire */}
        {onModifier && demarrerGlisser && !modeSelection && peutGlisser(rem, { lectureSeule, sectionType }) && (
          <PoigneeGlisser rem={rem} demarrer={demarrerGlisser} petite />
        )}
        <div style={{ flexShrink: 0, width: 100, paddingTop: 2 }}>
          {rem.numero != null && (
            <p style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: '#9C9591', marginBottom: 1 }}>n°{rem.numero}</p>
          )}
          <p style={{ fontSize: 11, color: '#5E5854' }}>
            {rem.est_nouveau && <span style={{ color: '#E8602C', marginRight: 2 }}>▶</span>}
            {fmtD(rem.date_note) ?? '—'}
          </p>
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', gap: 4 }}>
            <p
              onClick={onOuvrirSuite ? () => onOuvrirSuite(rem) : undefined}
              title={onOuvrirSuite ? 'Ajouter une suite' : undefined}
              style={{ ...descStyle, margin: 0, cursor: onOuvrirSuite ? 'pointer' : 'text' }}>
              {rem.description}
            </p>
            <AttrBadge rem={rem} lots={lots} interlocuteurs={interlocuteurs} sectionType={sectionType} />
            {proposee && <EtiquetteProposition petite />}
          </div>
          {aussi.length > 0 && (
            <p title="La même remarque figure aussi sous ces destinataires" style={{ fontSize: 11, color: '#5E5854', margin: '3px 0 0', fontStyle: 'italic' }}>
              Aussi pour : {aussi.join(', ')}
            </p>
          )}
          {proposee && <ExtraitProposition rem={rem} petit />}
          {proposee && !lectureSeule && (
            <div style={{ marginTop: 6 }}>
              <BoutonsProposition rem={rem} petit sectionType={sectionType} onModifier={modifier}
                ops={{ updateRemarque: onEdit, deleteRemarque: onDelete }} />
            </div>
          )}
          {(rem.date_echeance || (statut.clos && rem.date_cloture)) && (
            <p style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11, color: '#5E5854', marginTop: 3 }}>
              {rem.date_echeance && <span style={{ color: enRetard ? '#B8412C' : undefined, fontWeight: enRetard ? 500 : 400 }}>Pour le {fmtD(rem.date_echeance)}</span>}
              {enRetard && (
                <span style={{ fontSize: 10, fontWeight: 600, color: 'white', background: '#B8412C', borderRadius: 3, padding: '1px 6px' }}>En retard</span>
              )}
              {statut.clos && rem.date_cloture && (
                <span style={{ color: '#2A8A4E' }}>{statut.libelle} le {fmtD(rem.date_cloture)}</span>
              )}
            </p>
          )}
          {etapes.length > 1 && (
            <button
              type="button" onClick={() => setHistoriqueOuvert(o => !o)} data-compact
              aria-expanded={historiqueOuvert}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 4, padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: historiqueOuvert ? '#E8602C' : '#9C9591' }}
            >
              <History size={11} /> Historique · depuis le CR n°{etapes[0].crNumero}
            </button>
          )}
          {ftm && (
            <button
              type="button" onClick={() => ouvrirFtm(ftm)} data-compact
              title="Ouvrir la fiche de travaux modificatifs"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 5, marginRight: 8, padding: '2px 7px', borderRadius: 3, border: 'none', cursor: 'pointer', fontSize: 11, color: resumeFtm(ftm).couleur, background: resumeFtm(ftm).fond }}
            >
              <IconeFtm size={16} /> {resumeFtm(ftm).texte}
            </button>
          )}
          {zoneLibelle && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginTop: 5, marginRight: 8, padding: '2px 7px', borderRadius: 3, fontSize: 11, color: '#1B3A5C', background: 'rgba(27,58,92,0.10)' }}>
              {zoneLibelle}
            </span>
          )}
          {signature && (
            <span title="Observation d’un intervenant extérieur" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 5, marginRight: 8, padding: '2px 7px', borderRadius: 3, fontSize: 11, color: '#6B4E9B', background: 'rgba(107,78,155,0.10)' }}>
              <UserPen size={11} /> {signature}
            </span>
          )}
          {pastille && (
            <button
              type="button" onClick={() => plansCr.ouvrirPlacement(rem)} data-compact
              title="Voir la position sur le plan"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 5, marginRight: 8, padding: '2px 7px', borderRadius: 3, border: 'none', cursor: 'pointer', fontSize: 11, color: '#6B4E9B', background: 'rgba(107,78,155,0.10)' }}
            >
              <MapPin size={11} /> {planPastille?.nom ?? 'Plan'}
            </button>
          )}
          <PhotosDeRemarque ctl={photos} />
          {historiqueOuvert && (
            <ol style={{ listStyle: 'none', margin: '6px 0 0', padding: '6px 0 0 10px', borderLeft: '2px solid #E9E2D6' }}>
              {etapes.map(e => (
                <li key={e.crId} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 11, color: '#5E5854', padding: '2px 0', flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#9C9591', minWidth: 48 }}>CR n°{e.crNumero}</span>
                  {e.date && <span style={{ minWidth: 40 }}>{fmtJour(e.date, { day: '2-digit', month: '2-digit' })}</span>}
                  <span style={{ color: e.statut.couleur, fontWeight: 500 }}>{e.statut.libelle}</span>
                  {e.texteModifie && <span style={{ fontStyle: 'italic' }}>texte modifié : « {e.description} »</span>}
                </li>
              ))}
            </ol>
          )}
        </div>

        <div style={{ flexShrink: 0, paddingTop: 2 }}>
          <BadgeStatut rem={rem} onChange={code => onEdit(rem.id, changementStatut(code)).catch(() => {})} />
        </div>

        {!lectureSeule && <div style={{ display: 'flex', gap: 4, flexShrink: 0, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 360 }}>
          {!noReorder && (
            <>
              <button type="button" className="jga-action" onClick={() => onReorder(rem.id, 'up')} disabled={idx === 0} data-compact title="Monter" aria-label="Monter la remarque"
                style={{ ...styleAction({ desactive: idx === 0 }), padding: 0 }}><ChevronUp size={TAILLE_ICONE_ACTION} /></button>
              <button type="button" className="jga-action" onClick={() => onReorder(rem.id, 'down')} disabled={idx === total - 1} data-compact title="Descendre" aria-label="Descendre la remarque"
                style={{ ...styleAction({ desactive: idx === total - 1 }), padding: 0 }}><ChevronDown size={TAILLE_ICONE_ACTION} /></button>
            </>
          )}
          <button type="button" className="jga-action" onClick={modifier} data-compact title="Modifier la remarque" style={styleAction()}>
            <Pencil size={TAILLE_ICONE_ACTION} /> Modifier
          </button>
          <BoutonPhoto ctl={photos} />
          {plansCr.disponible && (
            <button
              type="button" className="jga-action" data-compact onClick={() => plansCr.ouvrirPlacement(rem)}
              title={pastille ? 'Déplacer la pastille sur le plan' : 'Placer sur un plan'}
              style={styleAction({ couleur: pastille ? '#6B4E9B' : '#5E5854' })}
            >
              <MapPin size={TAILLE_ICONE_ACTION} /> Plan
            </button>
          )}
          {onAddSousRemarque && (
            <button type="button" className="jga-action" onClick={() => (onOuvrirSuite ? onOuvrirSuite(rem) : setAddingSuivi(a => !a))} data-compact
              style={styleAction({ actif: addingSuivi })}
              title="Ajouter une suite"
            >
              <IconeSuite size={18} /> Suite
            </button>
          )}
        </div>}
      </div>

      {/* Sous-remarques existantes */}
      {sousSousRems.length > 0 && (
        <div style={{ marginLeft: 24, borderLeft: '2px solid #E9E2D6', paddingLeft: 12, marginTop: 2 }}>
          {sousSousRems.map(sr => (
            <SousRemarqueRow key={sr.id} sr={sr}
              onDelete={onDelete} onEdit={onEdit}
              onStatut={(id, code) => onEdit(id, changementStatut(code)).catch(() => {})}
            />
          ))}
        </div>
      )}

      {/* Formulaire d'ajout de suivi */}
      {addingSuivi && !lectureSeule && (
        <SousRemarqueForm
          crDate={crDate}
          onSave={async (data) => {
            await onAddSousRemarque(rem.id, data)
            setAddingSuivi(false)
          }}
          onCancel={() => setAddingSuivi(false)}
        />
      )}
    </div>
  )
}

// ─── Sous-section ──────────────────────────────────────────────────────────────

function SousSectionBlock({ ss, sectionId, ssIdx, ssTotal, crDate, lots, interlocuteurs, zones, sectionType, ops, filterFn }) {
  const [collapsed, setCollapsed]   = useState(false)
  const [addRem, setAddRem]         = useState(false)
  const [editSs, setEditSs]         = useState(false)
  const [ssCode, setSsCode]         = useState(ss.code)
  // Titres, ordre, ajout : l'agence. Un intervenant dépose ailleurs.
  const lectureSeule = !peutOrganiser(useCr())
  const [ssTitre, setSsTitre]       = useState(ss.titre)

  return (
    <div style={{ marginBottom: 8, paddingLeft: 12, borderLeft: '2px solid rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: collapsed ? 0 : 6 }}>
        <button onClick={() => setCollapsed(c => !c)} data-compact style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: '#9C9591', flexShrink: 0 }}>
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        </button>

        {editSs && !lectureSeule ? (
          <div style={{ display: 'flex', gap: 6, flex: 1, alignItems: 'center' }}>
            <input value={ssCode} onChange={e => setSsCode(e.target.value)} style={{ ...INPUT, width: 70, height: 30, fontSize: 12 }} onFocus={focusOn} onBlur={focusOff} />
            <input value={ssTitre} onChange={e => setSsTitre(e.target.value)} style={{ ...INPUT, flex: 1, height: 30, fontSize: 12 }} onFocus={focusOn} onBlur={focusOff} />
            <button type="button" onClick={async () => {
              await ops.updateSousSection(ss.id, { code: ssCode, titre: ssTitre })
              setEditSs(false)
            }} style={{ padding: '3px 10px', borderRadius: 3, fontSize: 11, border: 'none', backgroundColor: '#E8602C', color: 'white', cursor: 'pointer' }}>OK</button>
            <button type="button" onClick={() => setEditSs(false)} style={{ padding: '3px 8px', borderRadius: 3, fontSize: 11, border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151', cursor: 'pointer' }}><X size={11} /></button>
          </div>
        ) : (
          <span style={{ fontSize: 12, fontWeight: 500, color: '#374151', flex: 1 }}>
            <span style={{ color: '#5E5854' }}>{ss.code}</span> — {ss.titre}
          </span>
        )}

        {!lectureSeule && <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
          <button onClick={() => ops.reorderSousSection(sectionId, ss.id, 'up')} disabled={ssIdx === 0} data-compact style={{ padding: 3, background: 'none', border: 'none', cursor: ssIdx === 0 ? 'default' : 'pointer', color: ssIdx === 0 ? '#D1D5DB' : '#9C9591' }}><ChevronUp size={12} /></button>
          <button onClick={() => ops.reorderSousSection(sectionId, ss.id, 'down')} disabled={ssIdx === ssTotal - 1} data-compact style={{ padding: 3, background: 'none', border: 'none', cursor: ssIdx === ssTotal - 1 ? 'default' : 'pointer', color: ssIdx === ssTotal - 1 ? '#D1D5DB' : '#9C9591' }}><ChevronDown size={12} /></button>
          <button onClick={() => { setSsCode(ss.code); setSsTitre(ss.titre); setEditSs(!editSs) }} data-compact style={{ padding: 3, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}><Pencil size={12} /></button>
          <BoutonSupprimer onConfirm={() => ops.deleteSousSection(ss.id)} />
          <button onClick={() => setAddRem(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 8px', borderRadius: 3, fontSize: 11, border: '0.5px solid #2A8A4E', backgroundColor: 'rgba(42,138,78,0.12)', color: '#2A8A4E', cursor: 'pointer', marginLeft: 4 }}>
            <Plus size={10} /> Remarque
          </button>
        </div>}
      </div>

      {!collapsed && (
        <div style={{ paddingLeft: 4 }}>
          {addRem && !lectureSeule && (
            <RemarqueForm
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs}
              zones={zones}
              sectionType={sectionType}
              onSave={async (data) => {
                // Inclure section_id pour faciliter la navigation
                await ops.addRemarque(ss.id, { ...data, section_id: sectionId })
                setAddRem(false)
              }}
              onCancel={() => setAddRem(false)}
            />
          )}
          {ss.remarques.map((rem, i) => (
            <RemarqueRow
              key={rem.id}
              rem={rem}
              idx={i}
              total={ss.remarques.length}
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs}
              zones={zones}
              sectionType={sectionType}
              onEdit={ops.updateRemarque}
              onDelete={ops.deleteRemarque}
              onReorder={(id, dir) => ops.reorderRemarque(ss.id, id, dir)}
              onAddSousRemarque={ops.addSousRemarque}
              hidden={!filterFn(rem)}
            />
          ))}
          {ss.remarques.length === 0 && !addRem && (
            <p style={{ fontSize: 11, color: '#9C9591', fontStyle: 'italic', padding: '4px 0 4px 4px' }}>Aucune remarque</p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Vue groupée par destinataire (sections interlocuteurs) ───────────────────
// Évolution 3: tri par interlocuteur puis par date

function InterlocuteursGroupedView({ section, crDate, lots, interlocuteurs, zones, ops, filterFn }) {
  const allRems = [
    ...(section.directRemarques ?? []),
    ...(section.sousSections ?? []).flatMap(ss => ss.remarques ?? []),
  ]
  const visible = allRems.filter(filterFn)

  const sortByDate = (arr) =>
    [...arr].sort((a, b) => {
      const d1 = a.date_note ? new Date(a.date_note) : new Date(0)
      const d2 = b.date_note ? new Date(b.date_note) : new Date(0)
      if (d1 - d2 !== 0) return d1 - d2
      return new Date(a.created_at ?? 0) - new Date(b.created_at ?? 0)
    })

  const sansDestinataire = sortByDate(visible.filter(r => !r.lot_id && !r.interlocuteur_id && !r.copie_destinataire))

  // Destinataires supprimés depuis : regroupés sous le nom enregistré
  const parCopie = new Map()
  for (const r of visible) {
    if (!destinataireIntrouvable(r, lots, interlocuteurs)) continue
    const libelle = r.copie_destinataire ?? 'Destinataire supprimé'
    parCopie.set(libelle, [...(parCopie.get(libelle) ?? []), r])
  }
  const copieGroups = [...parCopie].map(([libelle, rems]) => ({
    key: `copie:${libelle}`,
    label: libelle.toUpperCase(),
    remarques: sortByDate(rems),
  }))

  const sortedLots = [...(lots ?? [])].sort((a, b) => (a.numero ?? 999) - (b.numero ?? 999))
  const lotGroups = sortedLots
    .map(l => ({
      key: `lot:${l.id}`,
      label: numeroLot(l) ? `LOT ${numeroLot(l)} — ${l.nom.toUpperCase()}` : l.nom.toUpperCase(),
      remarques: sortByDate(visible.filter(r => r.lot_id === l.id)),
    }))
    .filter(g => g.remarques.length > 0)

  const interloGroups = (interlocuteurs ?? [])
    .map(i => {
      const meta = CATEGORIE_META[i.categorie]
      const name = [i.prenom, i.nom].filter(Boolean).join(' ') || i.organisation || '—'
      return {
        key: `interlo:${i.id}`,
        label: `${name.toUpperCase()}${i.organisation ? ` — ${i.organisation.toUpperCase()}` : ''} (${(meta?.label ?? i.categorie).toUpperCase()})`,
        remarques: sortByDate(visible.filter(r => r.interlocuteur_id === i.id)),
      }
    })
    .filter(g => g.remarques.length > 0)

  const groups = [
    ...(sansDestinataire.length > 0 ? [{ key: 'none', label: 'SANS DESTINATAIRE', remarques: sansDestinataire }] : []),
    ...lotGroups,
    ...interloGroups,
    ...copieGroups,
  ]

  if (groups.length === 0) {
    return <p style={{ fontSize: 11, color: '#9C9591', fontStyle: 'italic', padding: '4px 0 4px 4px' }}>Aucune remarque</p>
  }

  return (
    <div>
      {groups.map(g => (
        <div key={g.key} style={{ marginBottom: 14 }}>
          <div style={{ backgroundColor: '#E9E2D6', padding: '4px 12px', fontSize: 11, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#5E5854', marginBottom: 6 }}>
            {g.label}
          </div>
          {g.remarques.map((rem, i) => (
            <RemarqueRow
              key={rem.id}
              rem={rem}
              idx={i}
              total={g.remarques.length}
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs ?? []}
              zones={zones}
              sectionType="interlocuteurs"
              onEdit={ops.updateRemarque}
              onDelete={ops.deleteRemarque}
              onReorder={() => {}}
              noReorder
              onAddSousRemarque={ops.addSousRemarque}
              hidden={false}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Parties VI et VII : une remarque par destinataire ───────────────────────
// Le rangement se calcule (remarquesLogique.js) ; « + » sur un titre écrit
// directement à ce destinataire.

function PartieRemarquesView({ section, crDate, lots, interlocuteurs, zones, ops, filterFn, onNouvelle, onOuvrirSuite, onModifier }) {
  const lectureSeule = !peutOrganiser(useCr())
  const { sections, filtreDestinataire } = useContext(EditeurContexte)
  const contexte = { lots, interlocuteurs: interlocuteurs ?? [] }
  // Une remarque de l'autre partie qui vise aussi un destinataire d'ici
  // s'affiche aussi sous lui (migration 096)
  const visibles = [
    ...(section.directRemarques ?? []),
    ...(section.sousSections ?? []).flatMap(ss => ss.remarques ?? []),
    ...remarquesInvitees(sections ?? [], section.type_section),
  ].filter(filterFn)
  const groupes = groupesDuFiltre(groupesDestinataires(visibles, contexte, { type: section.type_section }), filtreDestinataire, contexte)

  if (groupes.length === 0) {
    return <p style={{ fontSize: 11, color: '#9C9591', fontStyle: 'italic', padding: '4px 0 4px 4px' }}>Aucune remarque</p>
  }
  return (
    <div>
      {groupes.map(g => (
        <div key={g.cle} style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, backgroundColor: '#E9E2D6', padding: '4px 12px', fontSize: 11, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#5E5854', marginBottom: 6 }}>
            {couleurGroupe(g.cle, lots) && <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, background: couleurGroupe(g.cle, lots) }} />}
            <span style={{ flex: 1 }}>{g.titre}</span>
            {!lectureSeule && g.destinataire && (
              <button type="button" className="jga-action" onClick={() => onNouvelle(g.destinataire)} data-compact title={`Nouvelle remarque pour ${g.titre}`}
                style={{ ...styleAction({ couleur: '#2A8A4E', hauteur: 28 }), textTransform: 'none', letterSpacing: 0 }}>
                <Plus size={14} /> Remarque
              </button>
            )}
          </div>
          {g.remarques.map((rem, i) => (
            <RemarqueRow
              key={rem.id}
              rem={rem}
              idx={i}
              total={g.remarques.length}
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs ?? []}
              zones={zones}
              sectionType={section.type_section}
              onEdit={ops.updateRemarque}
              onDelete={ops.deleteRemarque}
              onReorder={() => {}}
              noReorder
              onAddSousRemarque={ops.addSousRemarque}
              onOuvrirSuite={onOuvrirSuite}
              onModifier={onModifier}
              hidden={false}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Section ──────────────────────────────────────────────────────────────────
// Évolution 2: remarques directes + bouton dédié
// Évolution 3: vue groupée pour sections 'interlocuteurs'

function SectionBlock({ section, sIdx, sTotal, crDate, lots, interlocuteurs, zones, ops, filterFn, onDragStart, onDragOver, onDrop, onDragEnd, isDragging, onNouvelle, onOuvrirSuite, onModifier }) {
  const [open, setOpen]               = useState(true)
  const [addSs, setAddSs]             = useState(false)
  const [addDirectRem, setAddDirectRem] = useState(false)
  const [newSsCode, setNewSsCode]     = useState('')
  const [newSsTitre, setNewSsTitre]   = useState('')
  const [editTitle, setEditTitle]     = useState(false)
  const [editRomain, setEditRomain]   = useState(section.numero_romain)
  const [editTitre, setEditTitre]     = useState(section.titre)
  const lectureSeule = !peutOrganiser(useCr())

  const sectionType = section.type_section ?? 'general'
  // VI et VII : rangées par destinataire, ni sous-section ni changement de type
  const partie = estPartieRemarques(section)

  const toggleType = async () => {
    const next = sectionType === 'interlocuteurs' ? 'general' : 'interlocuteurs'
    await ops.updateSection(section.id, { type_section: next })
  }

  return (
    <div
      style={{ marginBottom: 12, backgroundColor: 'white', borderRadius: 0, border: `0.5px solid ${isDragging ? '#E8602C' : 'rgba(0,0,0,0.08)'}`, overflow: 'hidden', opacity: isDragging ? 0.55 : 1, transition: 'opacity 0.15s, border-color 0.15s' }}
      onDragOver={e => { e.preventDefault(); onDragOver() }}
      onDrop={e => { e.preventDefault(); onDrop() }}
    >
      {/* En-tête de section */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', backgroundColor: '#FFF8F5', borderBottom: open ? '0.5px solid rgba(0,0,0,0.08)' : 'none' }}>
        {!lectureSeule && <div
          draggable
          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; onDragStart() }}
          onDragEnd={onDragEnd}
          style={{ cursor: 'grab', padding: '0 2px', color: '#C9C4C0', flexShrink: 0, display: 'flex', alignItems: 'center' }}
          title="Glisser pour réordonner"
        >
          <GripVertical size={14} />
        </div>}

        <button onClick={() => setOpen(o => !o)} data-compact style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: '#E8602C', flexShrink: 0 }}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <span style={{ fontSize: 12, fontWeight: 500, color: '#E8602C', backgroundColor: 'rgba(232,96,44,0.10)', borderRadius: 3, padding: '2px 8px', flexShrink: 0 }}>
          {section.numero_romain}
        </span>
        {editTitle && !lectureSeule ? (
          <div style={{ display: 'flex', gap: 6, flex: 1, alignItems: 'center' }}>
            <input value={editTitre} onChange={e => setEditTitre(e.target.value)} style={{ ...INPUT, flex: 1, height: 30, fontSize: 12, fontWeight: 500 }} onFocus={focusOn} onBlur={focusOff} />
            <input value={editRomain} onChange={e => setEditRomain(e.target.value)} style={{ ...INPUT, width: 60, height: 30, fontSize: 12 }} onFocus={focusOn} onBlur={focusOff} />
            <button type="button" onClick={async () => {
              await ops.updateSection(section.id, { titre: editTitre, numero_romain: editRomain })
              setEditTitle(false)
            }} style={{ padding: '3px 10px', borderRadius: 3, fontSize: 11, border: 'none', backgroundColor: '#E8602C', color: 'white', cursor: 'pointer' }}>OK</button>
            <button onClick={() => setEditTitle(false)} style={{ padding: '3px 8px', borderRadius: 3, fontSize: 11, border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151', cursor: 'pointer' }}><X size={11} /></button>
          </div>
        ) : (
          <span style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17', flex: 1, textTransform: 'uppercase' }}>{section.titre}</span>
        )}

        {/* Toggle type de section */}
        {!partie && <button
          onClick={toggleType}
          disabled={lectureSeule}
          title={sectionType === 'interlocuteurs' ? 'Section interlocuteurs — cliquer pour passer en général' : 'Section générale — cliquer pour passer en interlocuteurs'}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 8px', borderRadius: 3, fontSize: 10, border: 'none', cursor: lectureSeule ? 'default' : 'pointer',
            backgroundColor: sectionType === 'interlocuteurs' ? 'rgba(27,58,92,0.10)' : 'transparent',
            color: sectionType === 'interlocuteurs' ? '#1B3A5C' : '#C9C4C0',
            flexShrink: 0,
          }}
        >
          {sectionType === 'interlocuteurs'
            ? <><ToggleRight size={13} /> Interlocuteurs</>
            : <><ToggleLeft size={13} /> Général</>
          }
        </button>}

        {!lectureSeule && <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
          <button onClick={() => { setEditRomain(section.numero_romain); setEditTitre(section.titre); setEditTitle(!editTitle) }} data-compact style={{ padding: 3, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}><Pencil size={13} /></button>
          {!partie && <BoutonSupprimer taille={13} onConfirm={() => ops.deleteSection(section.id)} />}
        </div>}
      </div>

      {open && (
        <div style={{ padding: '12px 16px' }}>
          {partie ? (
            <PartieRemarquesView
              section={section}
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs}
              zones={zones}
              ops={ops}
              filterFn={filterFn}
              onNouvelle={onNouvelle}
              onOuvrirSuite={onOuvrirSuite}
              onModifier={onModifier}
            />
          ) : sectionType === 'interlocuteurs' ? (
            // Évolution 3: vue groupée par destinataire
            <InterlocuteursGroupedView
              section={section}
              crDate={crDate}
              lots={lots}
              interlocuteurs={interlocuteurs}
              zones={zones}
              ops={ops}
              filterFn={filterFn}
            />
          ) : (
            // Vue normale avec sous-sections + remarques directes
            <>
              {section.sousSections.map((ss, si) => (
                <SousSectionBlock
                  key={ss.id}
                  ss={ss}
                  sectionId={section.id}
                  ssIdx={si}
                  ssTotal={section.sousSections.length}
                  crDate={crDate}
                  lots={lots}
                  interlocuteurs={interlocuteurs}
                  zones={zones}
                  sectionType={sectionType}
                  ops={ops}
                  filterFn={filterFn}
                />
              ))}

              {/* Évolution 2: remarques directes de section */}
              {(section.directRemarques ?? []).length > 0 && (
                <div style={{ marginTop: section.sousSections.length > 0 ? 10 : 0 }}>
                  {section.sousSections.length > 0 && (
                    <p style={{ fontSize: 10, color: '#9C9591', textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 500, marginBottom: 6, borderBottom: '0.5px solid rgba(0,0,0,0.06)', paddingBottom: 4 }}>
                      Remarques directes
                    </p>
                  )}
                  {section.directRemarques.map((rem, i) => (
                    <RemarqueRow
                      key={rem.id}
                      rem={rem}
                      idx={i}
                      total={section.directRemarques.length}
                      crDate={crDate}
                      lots={lots}
                      interlocuteurs={interlocuteurs}
                      zones={zones}
                      sectionType={sectionType}
                      onEdit={ops.updateRemarque}
                      onDelete={ops.deleteRemarque}
                      onReorder={(id, dir) => ops.reorderSectionRemarque(section.id, id, dir)}
                      onAddSousRemarque={ops.addSousRemarque}
                      hidden={!filterFn(rem)}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* Formulaire remarque directe */}
          {addDirectRem && !lectureSeule && (
            <div style={{ marginTop: 8 }}>
              <RemarqueForm
                crDate={crDate}
                lots={lots}
                interlocuteurs={interlocuteurs}
                zones={zones}
                sectionType={sectionType}
                onSave={async (data) => { await ops.addSectionRemarque(section.id, data); setAddDirectRem(false) }}
                onCancel={() => setAddDirectRem(false)}
              />
            </div>
          )}

          {/* Ajout sous-section + remarque directe — pas dans VI / VII, où
              l'on écrit par « Nouvelle remarque » ou le « + » d'un destinataire */}
          {lectureSeule || partie ? null : addSs ? (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', backgroundColor: '#FAFAF9', borderRadius: 2, border: '0.5px solid rgba(0,0,0,0.08)' }}>
                <input value={newSsCode} onChange={e => setNewSsCode(e.target.value)} placeholder="1-1" style={{ ...INPUT, width: 70, height: 30, fontSize: 12 }} onFocus={focusOn} onBlur={focusOff} />
                <input value={newSsTitre} onChange={e => setNewSsTitre(e.target.value)} placeholder="Titre de la sous-section" style={{ ...INPUT, flex: 1, height: 30, fontSize: 12 }} onFocus={focusOn} onBlur={focusOff} />
                <button type="button" onClick={async () => {
                  if (!newSsTitre.trim()) return
                  await ops.addSousSection(section.id, { code: newSsCode || String(section.sousSections.length + 1), titre: newSsTitre })
                  setNewSsCode(''); setNewSsTitre(''); setAddSs(false)
                }} style={{ padding: '3px 10px', borderRadius: 3, fontSize: 11, border: 'none', backgroundColor: '#E8602C', color: 'white', cursor: 'pointer' }}>OK</button>
                <button type="button" onClick={() => setAddSs(false)} style={{ padding: 3, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}><X size={14} /></button>
              </div>
            </div>
          ) : (
            // Une section « interlocuteurs » est regroupée par destinataire : ses
            // sous-sections ne s'y affichent pas, on n'en propose donc pas.
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {sectionType !== 'interlocuteurs' && (
                <button onClick={() => { setAddSs(true); setAddDirectRem(false) }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 2, fontSize: 11, border: '0.5px dashed rgba(0,0,0,0.2)', backgroundColor: 'transparent', color: '#5E5854', cursor: 'pointer' }}>
                  <Plus size={11} /> Sous-section
                </button>
              )}
              {!addDirectRem && (
                <button onClick={() => { setAddDirectRem(true); setAddSs(false) }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 2, fontSize: 11, border: '0.5px dashed rgba(0,0,0,0.2)', backgroundColor: 'transparent', color: '#5E5854', cursor: 'pointer' }}>
                  <Plus size={11} /> {sectionType === 'interlocuteurs' ? 'Remarque' : 'Remarque directe'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Barre de filtre ──────────────────────────────────────────────────────────

function FilterBar({ filtre, setFiltre, lots, interlocuteurs, zones = [], nbVisibles, nbTotal }) {
  const basculerFamille = (id) => setFiltre(f => ({
    ...f, familles: f.familles.includes(id) ? f.familles.filter(x => x !== id) : [...f.familles, id],
  }))
  const pastille = (actif, couleur) => ({
    display: 'inline-flex', alignItems: 'center', gap: 5,
    padding: '4px 10px', borderRadius: 3, fontSize: 11, cursor: 'pointer',
    border: `0.5px solid ${actif ? couleur : 'rgba(0,0,0,0.12)'}`,
    backgroundColor: actif ? couleur : 'white',
    color: actif ? 'white' : '#5E5854', fontWeight: actif ? 500 : 400,
  })

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 260 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={13} color="#9C9591" style={{ position: 'absolute', left: 9, top: 8, pointerEvents: 'none' }} />
          <input
            type="search" value={filtre.recherche}
            onChange={e => setFiltre(f => ({ ...f, recherche: e.target.value }))}
            placeholder="Rechercher un mot, un n°…" aria-label="Rechercher dans les remarques"
            style={{ ...INPUT, height: 30, fontSize: 12, paddingLeft: 28 }} onFocus={focusOn} onBlur={focusOff}
          />
        </div>
        {(lots.length > 0 || interlocuteurs.length > 0) && (
          <select
            value={filtre.destinataire} aria-label="Destinataire"
            onChange={e => setFiltre(f => ({ ...f, destinataire: e.target.value }))}
            style={{ height: 30, padding: '0 8px', borderRadius: 2, fontSize: 12, border: `0.5px solid ${filtre.destinataire ? '#E8602C' : 'rgba(0,0,0,0.12)'}`, backgroundColor: 'white', outline: 'none', color: '#1F1B17', cursor: 'pointer', maxWidth: 220 }}
          >
            <option value="">Tous les destinataires</option>
            <option value="aucun">Sans destinataire</option>
            {lots.length > 0 && (
              <optgroup label="Lots / Entreprises">
                {lots.map(l => <option key={l.id} value={`lot:${l.id}`}>{libelleNumeroLot(l)}</option>)}
              </optgroup>
            )}
            {interlocuteurs.length > 0 && (
              <optgroup label="Interlocuteurs">
                {interlocuteurs.map(i => (
                  <option key={i.id} value={`interlo:${i.id}`}>{[i.prenom, i.nom].filter(Boolean).join(' ') || i.organisation}</option>
                ))}
              </optgroup>
            )}
          </select>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {zones.length > 0 && (
          <select
            value={filtre.zone} aria-label="Zone"
            onChange={e => setFiltre(f => ({ ...f, zone: e.target.value }))}
            style={{ height: 30, padding: '0 8px', borderRadius: 2, fontSize: 12, border: `0.5px solid ${filtre.zone ? '#1B3A5C' : 'rgba(0,0,0,0.12)'}`, backgroundColor: 'white', outline: 'none', color: '#1F1B17', cursor: 'pointer', maxWidth: 200 }}
          >
            <option value="">Toutes les zones</option>
            <option value="sans-zone">Sans zone</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.nom}</option>)}
          </select>
        )}
        {FAMILLES_STATUT.map(f => {
          const actif = filtre.familles.includes(f.id)
          return (
            <button key={f.id} type="button" aria-pressed={actif} onClick={() => basculerFamille(f.id)} style={pastille(actif, f.couleur)}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: actif ? 'white' : f.couleur }} />
              {f.libelle}
            </button>
          )
        })}
        <button type="button" aria-pressed={filtre.enRetard} onClick={() => setFiltre(f => ({ ...f, enRetard: !f.enRetard }))} style={pastille(filtre.enRetard, '#B8412C')}>
          En retard
        </button>
        {filtreActif(filtre) && (
          <>
            <span style={{ fontSize: 11, color: '#9C9591' }}>{nbVisibles} / {nbTotal}</span>
            <button type="button" onClick={() => setFiltre(FILTRE_VIDE)} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px 6px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: '#5E5854' }}>
              <X size={11} /> Effacer
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// ─── Modal nouvelle remarque globale ──────────────────────────────────────────
// Évolution 2: sous-section optionnelle ("Directement dans la section")

function NewRemarqueModal({ sections, crDate, lots, interlocuteurs, zones, ops, onClose }) {
  const { contributeur } = useCr()
  // Pour un intervenant extérieur, une seule destination possible
  const sectionsOffertes = contributeur
    ? sections.filter(s => s.type_section === 'intervenants')
    : sections
  const [secId, setSecId] = useState(sectionsOffertes[0]?.id ?? '')
  const sec     = sectionsOffertes.find(s => s.id === secId)
  const sousSecs = sec?.sousSections ?? []
  const [ssId, setSsId] = useState('')  // vide = directement dans la section

  const handleSecChange = (id) => {
    setSecId(id)
    setSsId('')
  }

  if (sectionsOffertes.length === 0) return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }}>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: '28px 32px', maxWidth: 420, width: '100%' }} onClick={e => e.stopPropagation()}>
        <p style={{ fontSize: 13, color: '#5E5854', marginBottom: 16 }}>Aucune section disponible. Ajoutez d'abord une section avant d'ajouter une remarque.</p>
        <button onClick={onClose} style={{ padding: '7px 14px', borderRadius: 2, fontSize: 12, border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151', cursor: 'pointer' }}>Fermer</button>
      </div>
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 200, overflowY: 'auto', padding: '40px 20px' }}>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: '24px 28px', width: '100%', maxWidth: 620 }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <h3 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17', margin: 0 }}>Nouvelle remarque</h3>
          <button onClick={onClose} data-compact style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 4 }}><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
          <div style={{ flex: 1 }}>
            <label style={LABEL}>Section</label>
            <select value={secId} onChange={e => handleSecChange(e.target.value)} style={{ ...INPUT, cursor: 'pointer' }} onFocus={focusOn} onBlur={focusOff}>
              {sectionsOffertes.map(s => (
                <option key={s.id} value={s.id}>{s.numero_romain} — {s.titre}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label style={LABEL}>
              Sous-section{' '}
              <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: '#C9C4C0', fontSize: 10 }}>(optionnel)</span>
            </label>
            <select value={ssId} onChange={e => setSsId(e.target.value)} style={{ ...INPUT, cursor: 'pointer' }} onFocus={focusOn} onBlur={focusOff}>
              <option value="">— Directement dans la section —</option>
              {sousSecs.map(ss => (
                <option key={ss.id} value={ss.id}>{ss.code} — {ss.titre}</option>
              ))}
            </select>
          </div>
        </div>

        <RemarqueForm
          crDate={crDate}
          lots={lots}
          interlocuteurs={interlocuteurs}
          zones={zones}
          sectionType={sec?.type_section ?? 'general'}
          onSave={async (data) => {
            if (ssId) {
              await ops.addRemarque(ssId, { ...data, section_id: secId })
            } else {
              await ops.addSectionRemarque(secId, data)
            }
            onClose()
          }}
          onCancel={onClose}
        />
      </div>
    </div>
  )
}

// ─── Export principal ─────────────────────────────────────────────────────────

export function CrSectionEditor({ sections, toutesSections = sections, crId, crDate, interlocuteurs, lotEntreprises, lots: lotsAffaire = null, zones = [], ftms = [], ouvrirFtm, ops, historique }) {
  const [addSec, setAddSec]             = useState(false)
  const [newSec, setNewSec]             = useState({ numero_romain: '', titre: '' })
  const [filtre, setFiltre]             = useState(FILTRE_VIDE)
  const [modeSelection, setModeSelection] = useState(false)
  const [selection, setSelection]       = useState(() => new Set())
  const [globalAddOpen, setGlobalAddOpen] = useState(false)
  const [dragId, setDragId]             = useState(null)
  const [dropBeforeId, setDropBeforeId] = useState(null)
  const acces = useCr()
  const { lectureSeule, contributeur } = acces
  // Sections et actions de masse : l'agence seule
  const organiser = peutOrganiser(acces)
  const [depotEnCours, setDepotEnCours] = useState(false)
  // Panneaux partagés avec le mode Visite : saisie adressée, suites
  const [panneau, setPanneau] = useState(null)
  const { ajouterPhotos } = useContext(PhotosContexte)
  const crPanneau = { id: crId, date_reunion: crDate }

  // Un intervenant extérieur ne choisit pas la section : ses observations vont
  // dans « Observations des intervenants », créée à la demande (migration 052).
  const deposerObservation = async () => {
    setDepotEnCours(true)
    try {
      await ops.sectionDesIntervenants()
      setGlobalAddOpen(true)
    } catch (err) {
      acces.signalerErreur(err)
    } finally {
      setDepotEnCours(false)
    }
  }

  // Tous les lots de l'affaire : une remarque peut viser un lot encore sans titulaire
  const lots = lotsAffaire ?? (lotEntreprises ?? []).map(le => le.lots).filter(Boolean)

  // Glisser une remarque vers un autre destinataire, comme au mode Visite
  const glisser = useGlisserRemarque({
    onDeposer: async (rem, cle) => {
      // Seul le destinataire du groupe d'où part le geste change (migration 096)
      const champs = await champsDepot(ops, sections, rem, cle, { lots, interlocuteurs: interlocuteurs ?? [] }, !!acces.plusieursDestinataires)
      await ops.updateRemarque(rem.id, champs).catch(() => {})
    },
  })

  const enregistrerAdressee = async (payload, { destinataire: cle, compressions }) => {
    if (panneau.type === 'modifier') {
      const champs = await champsModification(ops, sections, panneau.remarque, cle, payload)
      // Modifier une proposition de l'IA vaut validation
      await ops.updateRemarque(panneau.remarque.id, panneau.remarque.a_valider ? { ...champs, a_valider: false } : champs)
      return
    }
    const id = await creerRemarqueAdressee(ops, sections, cle, payload)
    if (compressions.length > 0) await ajouterPhotos(id, compressions).catch(() => {})
  }
  const toutesPrincipales = sections.flatMap(s => [...(s.directRemarques ?? []), ...(s.sousSections ?? []).flatMap(ss => ss.remarques ?? [])])


  const filterFn = (rem) => passeFiltre(rem, filtre, crDate)

  // Remarques principales de cette visite, à plat
  const toutes = useMemo(() => sections.flatMap(s => [
    ...(s.directRemarques ?? []),
    ...(s.sousSections ?? []).flatMap(ss => ss.remarques ?? []),
  ]), [sections])
  const visibles = toutes.filter(filterFn)
  // L'action groupée ne touche que ce qui est à l'écran : une remarque cochée
  // puis masquée par un filtre n'est pas modifiée à l'insu de l'utilisateur.
  const cibles = visibles.filter(r => selection.has(r.id)).map(r => r.id)

  const contexteEditeur = useMemo(() => {
    const versions = [
      ...(historique?.remarques ?? []).filter(r => r.cr_id !== crId),
      ...toutes,
    ]
    return {
      modeSelection,
      selection,
      basculerSelection: (id) => setSelection(prev => {
        const suivante = new Set(prev)
        if (suivante.has(id)) suivante.delete(id)
        else suivante.add(id)
        return suivante
      }),
      historiqueDe: (rem) => historiqueRemarque(rem, versions, historique?.crs),
      dateReference: crDate,
      ftms, ouvrirFtm,
      demarrerGlisser: glisser.demarrer,
      // Parties VI / VII : les remarques de l'autre partie qui visent aussi
      // un destinataire d'ici (migration 096), et le filtre du destinataire
      sections, filtreDestinataire: filtre.destinataire,
    }
  }, [modeSelection, selection, historique, crId, toutes, crDate, ftms, ouvrirFtm, glisser.demarrer, sections, filtre.destinataire])

  const quitterSelection = () => { setModeSelection(false); setSelection(new Set()) }

  const appliquerStatut = async (code) => {
    if (!code || cibles.length === 0) return
    try {
      await ops.changerStatutRemarques(cibles, code, PAR_CODE.get(code).clos)
      quitterSelection()
    } catch { /* signalé dans le bandeau du compte rendu */ }
  }

  const handleDrop = (targetId) => {
    if (!dragId || dragId === targetId) {
      setDragId(null); setDropBeforeId(null); return
    }
    const sorted = [...sections].sort((a, b) => a.ordre - b.ordre)
    const fromIdx = sorted.findIndex(s => s.id === dragId)
    const newOrder = [...sorted]
    const [moved] = newOrder.splice(fromIdx, 1)
    if (targetId === '_end') {
      newOrder.push(moved)
    } else {
      const toIdx = newOrder.findIndex(s => s.id === targetId)
      newOrder.splice(toIdx, 0, moved)
    }
    ops.reorderSectionsByIds(newOrder.map(s => s.id))
    setDragId(null)
    setDropBeforeId(null)
  }

  const openAddSec = () => {
    setNewSec({ numero_romain: nextRoman(sections), titre: '' })
    setAddSec(true)
  }

  return (
    <EditeurContexte.Provider value={contexteEditeur}>
    <div>
      <BandeDepot geste={glisser.geste} lots={lots} interlocuteurs={interlocuteurs ?? []} />
      {/* Barre supérieure : filtres, sélection, nouvelle remarque */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: '#FAF7F2', paddingBottom: 10, marginBottom: 4 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <FilterBar filtre={filtre} setFiltre={setFiltre} lots={lots} interlocuteurs={interlocuteurs ?? []} zones={zones} nbVisibles={visibles.length} nbTotal={toutes.length} />
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          {organiser && !modeSelection && toutes.length > 0 && (
            <button
              onClick={() => setModeSelection(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 2, fontSize: 12, border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151', cursor: 'pointer' }}
            >
              <CheckSquare size={13} /> Sélectionner
            </button>
          )}
          {!lectureSeule && <button
            onClick={contributeur ? deposerObservation : () => setPanneau({ type: 'nouvelle' })}
            disabled={depotEnCours}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '7px 14px', borderRadius: 2, fontSize: 12, fontWeight: 500,
              border: 'none', backgroundColor: '#2A8A4E', color: 'white', cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <MessageSquarePlus size={13} /> {contributeur ? 'Ajouter une observation' : 'Nouvelle remarque'}
          </button>}
          </div>
        </div>

        {modeSelection && !lectureSeule && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10, padding: '8px 12px', background: '#1F1B17', color: 'white', fontSize: 12 }}>
            <span style={{ fontWeight: 500 }}>
              {cibles.length === 0 ? 'Cochez les remarques à modifier' : `${cibles.length} remarque${cibles.length > 1 ? 's' : ''} sélectionnée${cibles.length > 1 ? 's' : ''}`}
            </span>
            <button
              onClick={() => setSelection(new Set(cibles.length === visibles.length ? [] : visibles.map(r => r.id)))}
              style={{ padding: '4px 10px', borderRadius: 2, fontSize: 12, border: '0.5px solid rgba(255,255,255,0.35)', background: 'transparent', color: 'white', cursor: 'pointer' }}
            >
              {cibles.length === visibles.length && visibles.length > 0 ? 'Tout désélectionner' : `Tout sélectionner (${visibles.length})`}
            </button>
            <select
              value="" disabled={cibles.length === 0}
              onChange={e => appliquerStatut(e.target.value)}
              aria-label="Changer le statut des remarques sélectionnées"
              style={{ height: 28, padding: '0 8px', borderRadius: 2, fontSize: 12, border: 'none', cursor: cibles.length ? 'pointer' : 'default', opacity: cibles.length ? 1 : 0.5 }}
            >
              <option value="">Changer le statut…</option>
              {FAMILLES_STATUT.map(f => (
                <optgroup key={f.id} label={f.libelle}>
                  {STATUTS.filter(x => x.famille === f.id).map(x => <option key={x.code} value={x.code}>{x.libelle}</option>)}
                </optgroup>
              ))}
            </select>
            <button onClick={quitterSelection} style={{ marginLeft: 'auto', padding: '4px 10px', borderRadius: 2, fontSize: 12, border: 'none', background: 'rgba(255,255,255,0.14)', color: 'white', cursor: 'pointer' }}>
              Terminer
            </button>
          </div>
        )}
      </div>

      {filtreActif(filtre) && visibles.length === 0 && (
        <p style={{ fontSize: 12, color: '#9C9591', padding: '10px 2px' }}>Aucune remarque ne correspond aux filtres.</p>
      )}

      {/* Vie du chantier (migration 098) : avant les remarques, comme dans le PDF */}
      <PartieVieChantier sections={toutesSections} cr={crPanneau} zones={zones} ops={ops} lectureSeule={lectureSeule} />

      {/* Sections */}
      {sections.map((sec) => (
        // L'id sert d'ancre : les puces de sections de l'accueil du CR font
        // défiler jusqu'ici.
        <div key={sec.id} id={`cr-section-${sec.id}`}>
          {dropBeforeId === sec.id && dragId !== sec.id && (
            <div style={{ height: 3, backgroundColor: '#E8602C', borderRadius: 2, margin: '-2px 0 6px', pointerEvents: 'none' }} />
          )}
          <SectionBlock
            section={sec}
            sIdx={sections.indexOf(sec)}
            sTotal={sections.length}
            crDate={crDate}
            lots={lots}
            interlocuteurs={interlocuteurs ?? []}
            zones={zones}
            ops={ops}
            filterFn={filterFn}
            isDragging={dragId === sec.id}
            onDragStart={() => setDragId(sec.id)}
            onDragOver={() => { if (dragId && dragId !== sec.id) setDropBeforeId(sec.id) }}
            onDrop={() => handleDrop(sec.id)}
            onDragEnd={() => { setDragId(null); setDropBeforeId(null) }}
            onNouvelle={(destinataire) => setPanneau({ type: 'nouvelle', destinataire })}
            onOuvrirSuite={(rem) => setPanneau({ type: 'suite', remarque: rem })}
            onModifier={(rem) => setPanneau({ type: 'modifier', remarque: rem })}
          />
        </div>
      ))}

      {/* Zone de drop fin de liste */}
      <div
        onDragOver={e => { e.preventDefault(); if (dragId) setDropBeforeId('_end') }}
        onDrop={e => { e.preventDefault(); handleDrop('_end') }}
        style={{ minHeight: 16 }}
      >
        {dropBeforeId === '_end' && (
          <div style={{ height: 3, backgroundColor: '#E8602C', borderRadius: 2, marginBottom: 6, pointerEvents: 'none' }} />
        )}
      </div>

      {/* Ajouter une section */}
      {!organiser ? null : addSec ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 14px', backgroundColor: 'white', borderRadius: 2, border: '0.5px solid rgba(0,0,0,0.08)', marginBottom: 8 }}>
          <input
            value={newSec.numero_romain}
            onChange={e => setNewSec(s => ({ ...s, numero_romain: e.target.value }))}
            placeholder="N° romain"
            style={{ ...INPUT, width: 80, height: 32, fontSize: 12 }}
            onFocus={focusOn} onBlur={focusOff}
          />
          <input
            value={newSec.titre}
            onChange={e => setNewSec(s => ({ ...s, titre: e.target.value }))}
            placeholder="Titre de la section"
            style={{ ...INPUT, flex: 1, height: 32, fontSize: 12 }}
            onFocus={focusOn} onBlur={focusOff}
            autoFocus
            onKeyDown={async e => {
              if (e.key === 'Enter' && newSec.numero_romain.trim() && newSec.titre.trim()) {
                await ops.addSection({ numero_romain: newSec.numero_romain, titre: newSec.titre, type_section: 'general' })
                setAddSec(false)
              }
            }}
          />
          <button type="button" onClick={async () => {
            if (!newSec.numero_romain.trim() || !newSec.titre.trim()) return
            await ops.addSection({ numero_romain: newSec.numero_romain, titre: newSec.titre, type_section: 'general' })
            setAddSec(false)
          }} style={{ padding: '4px 12px', borderRadius: 2, fontSize: 12, border: 'none', backgroundColor: '#E8602C', color: 'white', cursor: 'pointer' }}>OK</button>
          <button type="button" onClick={() => setAddSec(false)} style={{ padding: 4, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}><X size={14} /></button>
        </div>
      ) : (
        <button
          onClick={openAddSec}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 2, fontSize: 12, border: '0.5px dashed rgba(0,0,0,0.2)', backgroundColor: 'transparent', color: '#5E5854', cursor: 'pointer' }}
        >
          <Plus size={13} /> Ajouter une section
        </button>
      )}

      {(panneau?.type === 'nouvelle' || panneau?.type === 'modifier') && (
        <PanneauRemarque
          remarque={panneau.type === 'modifier' ? panneau.remarque : null}
          cr={crPanneau} lots={lots} interlocuteurs={interlocuteurs ?? []} zones={zones}
          destinataireInitial={panneau.destinataire ?? null}
          numeros={numerosParties(sections)}
          onEnregistrer={enregistrerAdressee}
          // Au bureau, une remarque se supprime même si elle a des suites
          // (elles partent avec elle, en base comme leurs photos)
          onSupprimer={panneau.type === 'modifier' && !lectureSeule && peutModifierRemarque(panneau.remarque, acces) ? (rem) => ops.deleteRemarque(rem.id) : null}
          onFermer={() => setPanneau(null)}
          signalerErreur={acces.signalerErreur}
        />
      )}
      {panneau?.type === 'suite' && (
        <PanneauSuite
          remarque={toutesPrincipales.find(r => r.id === panneau.remarque.id) ?? panneau.remarque}
          cr={crPanneau} lectureSeule={lectureSeule} acces={acces} ops={ops}
          onModifier={rem => setPanneau({ type: 'modifier', remarque: rem })}
          onFermer={() => setPanneau(null)} signalerErreur={acces.signalerErreur}
        />
      )}

      {/* Observation d'un intervenant extérieur : dans sa section dédiée */}
      {globalAddOpen && !lectureSeule && (
        <NewRemarqueModal
          sections={sections}
          crDate={crDate}
          lots={lots}
          interlocuteurs={interlocuteurs ?? []}
          zones={zones}
          ops={ops}
          onClose={() => setGlobalAddOpen(false)}
        />
      )}
    </div>
    </EditeurContexte.Provider>
  )
}
