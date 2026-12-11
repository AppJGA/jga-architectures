import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, FileDown, X, AlertTriangle, FileSpreadsheet, ChevronDown, Check, ListFilter } from 'lucide-react'
import { IconeFinancierChantier, IconeFtm } from '../../../shared/icones/IconesAffaire'
import { useSuiviFinancier } from '../../../shared/hooks/useSuiviFinancier'
import { useAffaire } from '../../../shared/hooks/useAffaires'
import { useFtm } from '../../../shared/hooks/useFtm'
import { supabase } from '../../../core/supabase/client'
import { AffaireFormModal } from '../../../dashboard/AffaireFormModal'
import { FtmFormModal } from '../ftm/FtmFormModal'
import { generateFtmPdf } from '../ftm/generateFtmPdf'
import { referenceFtm } from '../ftm/ligneFinanciereLogique'
import { ModaleConfirmation } from '../../../shared/components/ModaleConfirmation'
import { numeroLot, libelleNumeroLot } from '../../../shared/lots/numeroLot'
import { formatEuros } from '../../../shared/montants'
import { libelleTva, formatPourcent } from './situationsLogique'
import { OngletSituations } from './OngletSituations'
import { OngletFinChantier } from './OngletFinChantier'
import { exporterSuiviFinancierExcel } from './exportFinancierExcel'
import { ExportFinancierModal } from './ExportFinancierModal'

// ─── Constantes ───────────────────────────────────────────────────────────────

const CAT = {
  aleas:          { label: 'Aléa chantier',    color: '#E8602C', bg: 'rgba(232,96,44,0.10)', emoji: '🔶' },
  adaptation_moe: { label: 'Adapt./Err. MOE',  color: '#4B5563', bg: '#F3F4F6', emoji: '🔧' },
  demande_mo:     { label: 'Demande MO',       color: '#1B3A5C', bg: 'rgba(27,58,92,0.10)', emoji: '👤' },
}

const STATUT = {
  avenant_signe: { label: 'Avenant signé', bg: 'rgba(42,138,78,0.12)', color: '#2A8A4E' },
  devis_valide:  { label: 'Devis validé',  bg: 'rgba(232,96,44,0.10)', color: '#993C1D' },
  en_attente:    { label: 'En attente',    bg: '#FEF3C7', color: '#92400E' },
  refuse:        { label: 'Refusé',        bg: '#F1EFE8', color: '#9C9591' },
}

const FILTERS = [
  { id: 'all', label: 'Tous' },
  { id: 'avenant_signe', label: 'Avenants signés' },
  { id: 'devis_valide',  label: 'Devis validés' },
  { id: 'en_attente',    label: 'En attente' },
  { id: 'refuse',        label: 'Refusés' },
]

const PLACEHOLDERS = {
  aleas:          'Ex : Travaux supplémentaires suite découverte amiante…',
  adaptation_moe: 'Ex : Correction des plans de réservations…',
  demande_mo:     "Ex : Ajout d'une cloison demandée par le MO…",
}

// Flex widths partagés
const C = { des: 3, ent: 2, ale: 1.5, ada: 1.5, mo: 1.5, ht: 1.5, pct: 0.8, ttc: 1.5, act: 0.5 }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function euro(v) {
  if (v == null || v === 0) return null
  return formatEuros(v)
}

function pct(v) {
  if (v == null) return null
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(1)} %`
}

function colorDelta(v) {
  if (v <= 0) return '#2A8A4E'
  if (v <= 5) return '#E8602C'
  return '#B8412C'
}

function montantColor(v, cat) {
  if (!v) return 'var(--jga-beige)'
  if (v < 0) return '#2A8A4E'
  if (cat === 'aleas') return '#E8602C'
  if (cat === 'demande_mo') return '#1B3A5C'
  return '#B8412C'
}

function formatTvaPct(tva) {
  if (!tva) return '20 %'
  const p = (tva - 1) * 100
  return p % 1 === 0 ? `${p.toFixed(0)} %` : `${p.toFixed(1).replace('.', ',')} %`
}

// ─── Styles partagés ──────────────────────────────────────────────────────────

const INPUT = {
  height: 38, padding: '0 12px', fontSize: 13, color: '#1F1B17',
  border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2,
  backgroundColor: '#FAFAF9', outline: 'none', boxSizing: 'border-box', width: '100%',
}

const LABEL = {
  display: 'block', fontSize: 11, fontWeight: 500,
  color: 'var(--jga-beige)', letterSpacing: '0.05em',
  textTransform: 'uppercase', marginBottom: 4,
}

// ─── Row / Cell layout ────────────────────────────────────────────────────────

function Row({ children, bg, border, style }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 4,
      padding: '7px 14px', backgroundColor: bg,
      borderTop: border ? '0.5px solid rgba(0,0,0,0.06)' : 'none',
      ...style,
    }}>
      {children}
    </div>
  )
}

function Cel({ flex, right, bold, color, muted, children, indent, clip }) {
  return (
    <div style={{
      flex,
      textAlign: right ? 'right' : 'left',
      fontWeight: bold ? 500 : 400,
      fontSize: 12,
      color: color ?? (muted ? 'var(--jga-beige)' : '#1F1B17'),
      paddingLeft: indent ? 18 : 0,
      overflow: clip ? 'hidden' : 'visible',
      textOverflow: clip ? 'ellipsis' : 'clip',
      whiteSpace: clip ? 'nowrap' : 'normal',
    }}>
      {children}
    </div>
  )
}

// ─── LigneFinanciereModal ─────────────────────────────────────────────────────

function LigneModal({ lots, editingLigne, defaultLotId, onSave, onClose, tva }) {
  const [lotId, setLotId] = useState(editingLigne?.lot_id ?? defaultLotId ?? lots[0]?.id ?? '')
  const [categorie, setCategorie] = useState(editingLigne?.categorie ?? 'aleas')
  const [intitule, setIntitule] = useState(editingLigne?.intitule ?? '')
  const [absValue, setAbsValue] = useState(Math.abs(editingLigne?.montant_ht ?? 0) || '')
  const [isNegative, setIsNegative] = useState((editingLigne?.montant_ht ?? 0) < 0)
  const [statut, setStatut] = useState(editingLigne?.statut ?? 'en_attente')
  const [reference, setReference] = useState(editingLigne?.reference ?? '')
  const [dateDevis, setDateDevis] = useState(editingLigne?.date_devis ?? '')
  const [numeroAvenant, setNumeroAvenant] = useState(editingLigne?.numero_avenant ?? '')
  const [commentaire, setCommentaire] = useState(editingLigne?.commentaire ?? '')
  const [saving, setSaving] = useState(false)

  const computedMontant = () => {
    const abs = Math.abs(Number(absValue) || 0)
    return categorie === 'aleas' ? abs : isNegative ? -abs : abs
  }
  const computedTtc = computedMontant() * (tva ?? 1.20)
  const canSave = intitule.trim() && absValue !== '' && lotId

  const handleSubmit = async () => {
    if (!canSave) return
    setSaving(true)
    await onSave({
      lot_id: lotId, categorie, intitule: intitule.trim(), montant_ht: computedMontant(), statut,
      reference: reference.trim() || null,
      date_devis: dateDevis || null,
      numero_avenant: String(numeroAvenant).trim() || null,
      commentaire: commentaire.trim() || null,
    })
    setSaving(false)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 28, width: '100%', maxWidth: 500, maxHeight: '90vh', overflowY: 'auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>
            {editingLigne ? 'Modifier la ligne' : 'Nouvelle ligne'}
          </h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Lot */}
          <div>
            <label style={LABEL}>Lot</label>
            <select value={lotId} onChange={e => setLotId(e.target.value)} style={{ ...INPUT, height: 38 }}>
              {lots.map(l => (
                <option key={l.id} value={l.id}>{libelleNumeroLot(l)}</option>
              ))}
            </select>
          </div>

          {/* Catégorie */}
          <div>
            <label style={LABEL}>Catégorie</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
              {Object.entries(CAT).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategorie(key)}
                  style={{
                    padding: '9px 6px', borderRadius: 2, cursor: 'pointer',
                    border: `1.5px solid ${categorie === key ? cfg.color : 'rgba(0,0,0,0.1)'}`,
                    backgroundColor: categorie === key ? cfg.bg : 'transparent',
                    fontSize: 11, fontWeight: 500,
                    color: categorie === key ? cfg.color : '#5E5854',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 14, marginBottom: 3 }}>{cfg.emoji}</div>
                  {cfg.label}
                </button>
              ))}
            </div>
          </div>

          {/* Intitulé */}
          <div>
            <label style={LABEL}>Intitulé *</label>
            <textarea
              value={intitule}
              onChange={e => setIntitule(e.target.value)}
              rows={2}
              placeholder={PLACEHOLDERS[categorie]}
              style={{ ...INPUT, height: 'auto', padding: '8px 12px', resize: 'none' }}
            />
          </div>

          {/* Montant */}
          <div>
            <label style={LABEL}>Montant HT (€) *</label>
            <div style={{ display: 'flex', gap: 0 }}>
              {categorie !== 'aleas' && (
                <button
                  type="button"
                  onClick={() => setIsNegative(!isNegative)}
                  style={{
                    width: 38, height: 38, flexShrink: 0,
                    border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 0,
                    borderRight: 'none',
                    backgroundColor: isNegative ? 'rgba(42,138,78,0.12)' : 'rgba(232,96,44,0.10)',
                    color: isNegative ? '#2A8A4E' : '#B8412C',
                    fontSize: 18, fontWeight: 500, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {isNegative ? '−' : '+'}
                </button>
              )}
              <input
                type="number"
                min={0}
                step="0.01"
                value={absValue}
                onChange={e => setAbsValue(e.target.value)}
                placeholder="0"
                style={{
                  ...INPUT,
                  flex: 1,
                  borderRadius: categorie !== 'aleas' ? '0 8px 8px 0' : 8,
                }}
              />
            </div>
            {absValue !== '' && Number(absValue) > 0 && (
              <p style={{ fontSize: 11, color: 'var(--jga-beige)', marginTop: 4 }}>
                ≈ {euro(computedTtc)} TTC
              </p>
            )}
          </div>

          {/* Statut + Référence */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={LABEL}>Statut</label>
              <select value={statut} onChange={e => setStatut(e.target.value)} style={{ ...INPUT, height: 38 }}>
                {Object.entries(STATUT).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={LABEL}>Avenant n°</label>
              <input
                value={numeroAvenant}
                onChange={e => setNumeroAvenant(e.target.value)}
                placeholder="Ex : 1"
                style={INPUT}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '3fr 2fr', gap: 10 }}>
            <div>
              <label style={LABEL}>Devis (référence)</label>
              <input
                value={reference}
                onChange={e => setReference(e.target.value)}
                placeholder="N° du devis"
                style={INPUT}
              />
            </div>
            <div>
              <label style={LABEL}>Date du devis</label>
              <input type="date" value={dateDevis ?? ''} onChange={e => setDateDevis(e.target.value)} style={INPUT} />
            </div>
          </div>

          <div>
            <label style={LABEL}>Commentaire</label>
            <textarea
              value={commentaire}
              onChange={e => setCommentaire(e.target.value)}
              rows={2}
              placeholder="Ex : en attente de validation du maître d'ouvrage"
              style={{ ...INPUT, height: 'auto', padding: '8px 12px', resize: 'none' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button onClick={onClose} style={{ padding: '8px 14px', borderRadius: 2, border: '0.5px solid rgba(0,0,0,0.15)', background: 'none', fontSize: 12, cursor: 'pointer', color: '#5E5854' }}>
            Annuler
          </button>
          <button
            onClick={handleSubmit}
            disabled={!canSave || saving}
            style={{ padding: '8px 16px', borderRadius: 2, border: 'none', backgroundColor: '#2A8A4E', color: 'white', fontSize: 12, fontWeight: 500, cursor: 'pointer', opacity: !canSave || saving ? 0.5 : 1 }}
          >
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Bandeau totaux ───────────────────────────────────────────────────────────

function StatCard({ label, valueEl, sub, subColor, alertBg }) {
  return (
    <div style={{ flex: 1, backgroundColor: alertBg ?? '#FAF7F2', borderRadius: 2, padding: '12px 14px', minWidth: 0 }}>
      <p style={{ fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: 4 }}>
        {label}
      </p>
      {valueEl}
      {sub && <p style={{ fontSize: 11, color: subColor ?? '#9C9591', marginTop: 2 }}>{sub}</p>}
    </div>
  )
}

function Bandeau({ totaux, affaire }) {
  const { marches_base_ht, total_aleas_ht, total_adaptation_ht, total_mo_ht, total_general_ht, total_general_ttc, delta_pct, alea_budget_pct } = totaux
  const seuilPct = affaire?.seuil_aleas_pct ?? 5
  const aleaAlert = alea_budget_pct > seuilPct

  return (
    <div style={{ backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)', padding: '14px 20px', flexShrink: 0 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <StatCard
          label="Marchés base"
          valueEl={<p style={{ fontSize: 17, fontWeight: 500, color: '#1F1B17' }}>{euro(marches_base_ht) ?? '—'} HT</p>}
        />
        <StatCard
          label="Aléas chantier"
          alertBg={aleaAlert ? '#FEF3C7' : undefined}
          valueEl={<p style={{ fontSize: 17, fontWeight: 500, color: aleaAlert ? '#92400E' : '#E8602C' }}>{total_aleas_ht ? `+${euro(total_aleas_ht)} HT` : '—'}</p>}
          sub={marches_base_ht > 0 ? `${alea_budget_pct.toFixed(1)} % / ${seuilPct} % contractuels` : null}
          subColor={aleaAlert ? '#92400E' : undefined}
        />
        <StatCard
          label="Adapt. / Err. MOE"
          valueEl={<p style={{ fontSize: 17, fontWeight: 500, color: montantColor(total_adaptation_ht, 'adaptation_moe') }}>{total_adaptation_ht ? (total_adaptation_ht > 0 ? '+' : '') + euro(total_adaptation_ht) + ' HT' : '—'}</p>}
        />
        <StatCard
          label="Demandes MO"
          valueEl={<p style={{ fontSize: 17, fontWeight: 500, color: '#1B3A5C' }}>{total_mo_ht ? (total_mo_ht > 0 ? '+' : '') + euro(total_mo_ht) + ' HT' : '—'}</p>}
        />
        <StatCard
          label="Total chantier"
          valueEl={
            <>
              <p style={{ fontSize: 17, fontWeight: 500, color: colorDelta(delta_pct) }}>{euro(total_general_ht) ?? '—'} HT</p>
              <p style={{ fontSize: 12, color: '#9C9591', marginTop: 1 }}>{euro(total_general_ttc)} TTC</p>
            </>
          }
          sub={marches_base_ht > 0 ? pct(delta_pct) : null}
          subColor={colorDelta(delta_pct)}
        />
      </div>
    </div>
  )
}

// ─── Table header ─────────────────────────────────────────────────────────────

const TH = { fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.06em', textTransform: 'uppercase' }

function TableHeader({ tva }) {
  return (
    <div style={{ display: 'flex', gap: 4, padding: '8px 14px', backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.06)', flexShrink: 0 }}>
      <div style={{ flex: C.des, ...TH }}>Lot / Désignation</div>
      <div style={{ flex: C.ent, ...TH }}>Entreprise</div>
      <div style={{ flex: C.ale, textAlign: 'right', ...TH }}>Aléas</div>
      <div style={{ flex: C.ada, textAlign: 'right', ...TH }}>Adapt. MOE</div>
      <div style={{ flex: C.mo,  textAlign: 'right', ...TH }}>Dem. MO</div>
      <div style={{ flex: C.ht,  textAlign: 'right', ...TH }}>Total HT</div>
      <div style={{ flex: C.pct, textAlign: 'right', ...TH }}>%</div>
      <div
        title={`TVA ${formatTvaPct(tva)} par défaut (paramètres de l'affaire) ; un lot peut avoir son propre taux, réglé dans Entreprises & Lots`}
        style={{ flex: C.ttc, textAlign: 'right', ...TH, cursor: 'help' }}
      >
        Total TTC
      </div>
      <div style={{ flex: C.act }} />
    </div>
  )
}

// ─── Statut d'une ligne, modifiable sur place ─────────────────────────────────
//
// L'étiquette porte une flèche : un menu change le statut sans ouvrir la
// fiche. Une ligne de FTM suit la décision de sa fiche : son menu écrit la
// décision (accepté, en attente, renoncé), jamais la ligne seule — elle se
// désaccorderait de la fiche. « Devis validé » n'a pas d'équivalent pour une
// fiche. Menu en portail : les lots coupent ce qui dépasse.

const STATUTS_FTM = ['avenant_signe', 'en_attente', 'refuse']

function MenuStatut({ ligne, onChanger }) {
  const st = STATUT[ligne.statut] ?? STATUT.en_attente
  const bouton = useRef(null)
  const menu = useRef(null)
  const [position, setPosition] = useState(null)
  const [enCours, setEnCours] = useState(false)
  const ouvert = position !== null

  useEffect(() => {
    if (!ouvert) return
    const fermer = () => setPosition(null)
    const surClic = (e) => {
      if (menu.current?.contains(e.target) || bouton.current?.contains(e.target)) return
      fermer()
    }
    const surTouche = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermer() } }
    document.addEventListener('pointerdown', surClic, true)
    window.addEventListener('keydown', surTouche, true)
    // La liste défile sous le menu : il se ferme plutôt que de flotter ailleurs
    window.addEventListener('scroll', fermer, true)
    window.addEventListener('resize', fermer)
    return () => {
      document.removeEventListener('pointerdown', surClic, true)
      window.removeEventListener('keydown', surTouche, true)
      window.removeEventListener('scroll', fermer, true)
      window.removeEventListener('resize', fermer)
    }
  }, [ouvert])

  const etiquette = {
    fontSize: 10, fontWeight: 500, backgroundColor: st.bg, color: st.color, borderRadius: 3,
    padding: '1px 7px', whiteSpace: 'nowrap', flexShrink: 0, textDecoration: 'none',
  }
  if (!onChanger) return <span style={etiquette}>{st.label}</span>

  const choix = ligne.ftm_id ? STATUTS_FTM : Object.keys(STATUT)
  const basculer = () => {
    if (ouvert) { setPosition(null); return }
    const r = bouton.current.getBoundingClientRect()
    setPosition({ top: r.bottom + 4, left: r.left })
  }
  const choisir = async (statut) => {
    setPosition(null)
    if (statut === ligne.statut) return
    setEnCours(true)
    await onChanger(ligne, statut)
    setEnCours(false)
  }

  return (
    <>
      <button ref={bouton} type="button" onClick={basculer} disabled={enCours}
        title={ligne.ftm_id ? 'Changer la décision de la fiche' : 'Changer le statut'}
        aria-haspopup="menu" aria-expanded={ouvert}
        style={{
          ...etiquette, display: 'inline-flex', alignItems: 'center', gap: 3, minHeight: 0,
          border: `0.5px solid ${ouvert ? st.color : 'transparent'}`, cursor: 'pointer',
          padding: '1px 4px 1px 7px', opacity: enCours ? 0.5 : 1,
        }}>
        {st.label}
        <ChevronDown size={11} strokeWidth={2.2} />
      </button>
      {ouvert && createPortal(
        <div ref={menu} role="menu" style={{
          position: 'fixed', top: position.top, left: position.left, zIndex: 400,
          minWidth: 170, backgroundColor: 'white', border: '0.5px solid rgba(0,0,0,0.15)',
          boxShadow: '0 6px 20px rgba(0,0,0,0.12)', padding: 4,
        }}>
          {ligne.ftm_id && (
            <p style={{ margin: 0, padding: '4px 8px 6px', fontSize: 10, color: '#9C9591' }}>Décision de la fiche</p>
          )}
          {choix.map(code => {
            const s = STATUT[code]
            const actuel = code === ligne.statut
            return (
              <button key={code} type="button" role="menuitem" onClick={() => choisir(code)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 32,
                  padding: '4px 8px', border: 'none', background: actuel ? '#FAF7F2' : 'transparent',
                  cursor: 'pointer', textAlign: 'left',
                }}>
                <span style={{ fontSize: 11, fontWeight: 500, backgroundColor: s.bg, color: s.color, borderRadius: 3, padding: '2px 8px', whiteSpace: 'nowrap' }}>
                  {s.label}
                </span>
                <span style={{ flex: 1 }} />
                {actuel && <Check size={13} color="#2A8A4E" />}
              </button>
            )
          })}
        </div>,
        document.body
      )}
    </>
  )
}

// ─── Filtre par statut : un seul bouton, la liste dans un menu ───────────────

function BoutonFiltre({ filtre, onChange }) {
  const [ouvert, setOuvert] = useState(false)
  const zone = useRef(null)
  const actif = filtre !== 'all'
  const libelleActif = FILTERS.find(f => f.id === filtre)?.label

  useEffect(() => {
    if (!ouvert) return
    const surClic = (e) => { if (!zone.current?.contains(e.target)) setOuvert(false) }
    const surTouche = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOuvert(false) } }
    document.addEventListener('pointerdown', surClic, true)
    window.addEventListener('keydown', surTouche, true)
    return () => {
      document.removeEventListener('pointerdown', surClic, true)
      window.removeEventListener('keydown', surTouche, true)
    }
  }, [ouvert])

  return (
    <div ref={zone} style={{ position: 'relative' }}>
      <button type="button" onClick={() => setOuvert(o => !o)} aria-haspopup="menu" aria-expanded={ouvert}
        aria-label={actif ? `Filtrer par statut (filtre : ${libelleActif})` : 'Filtrer par statut'}
        title={actif ? `Filtre : ${libelleActif}` : 'Filtrer par statut'}
        style={{
          position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 34, height: 32, minHeight: 0, borderRadius: 2, cursor: 'pointer',
          border: actif || ouvert ? '1.5px solid #2A8A4E' : '0.5px solid rgba(0,0,0,0.12)',
          backgroundColor: actif ? '#2A8A4E' : 'white', color: actif ? 'white' : '#5E5854',
        }}>
        <ListFilter size={16} strokeWidth={2} />
        {actif && (
          <span style={{
            position: 'absolute', top: -4, right: -4, width: 9, height: 9, borderRadius: '50%',
            backgroundColor: '#E8602C', border: '1.5px solid white',
          }} />
        )}
      </button>
      {ouvert && (
        <div role="menu" style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 60, minWidth: 190,
          backgroundColor: 'white', border: '0.5px solid rgba(0,0,0,0.15)',
          boxShadow: '0 6px 20px rgba(0,0,0,0.12)', padding: 4,
        }}>
          <p style={{ margin: 0, padding: '4px 8px 6px', fontSize: 10, fontWeight: 600, color: '#9C9591', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Afficher
          </p>
          {FILTERS.map(f => {
            const choisi = f.id === filtre
            return (
              <button key={f.id} type="button" role="menuitemradio" aria-checked={choisi}
                onClick={() => { onChange(f.id); setOuvert(false) }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 34,
                  padding: '4px 8px', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 12,
                  background: choisi ? 'rgba(42,138,78,0.10)' : 'transparent',
                  color: choisi ? '#2A8A4E' : '#1F1B17', fontWeight: choisi ? 600 : 400,
                }}>
                <span style={{ flex: 1 }}>{f.label}</span>
                {choisi && <Check size={13} color="#2A8A4E" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Ajouter une ligne au lot : bouton plein, bien visible au bout de la ligne
function BoutonAjouter({ onClick }) {
  return (
    <button type="button" onClick={onClick} title="Ajouter un travail supplémentaire à ce lot"
      aria-label="Ajouter une ligne à ce lot"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 28, height: 28, minHeight: 0, flexShrink: 0, borderRadius: 3, border: 'none',
        backgroundColor: 'var(--affaire-accent, #2A8A4E)', color: 'white', cursor: 'pointer',
        boxShadow: '0 1px 2px rgba(0,0,0,0.15)',
      }}>
      <Plus size={17} strokeWidth={2.4} />
    </button>
  )
}

// ─── Lot section ──────────────────────────────────────────────────────────────

function LigneRow({ ligne, filter, onEdit, onDelete, onOpenFtm, onChangerStatut }) {
  const [hovered, setHovered] = useState(false)
  if (filter !== 'all' && ligne.statut !== filter) return null

  const isRefuse = ligne.statut === 'refuse'
  const cat = ligne.categorie
  // Toucher le nom ouvre la même fenêtre que le crayon (la fiche pour une
  // FTM, consultable même en lecture seule)
  const ouvrir = ligne.ftm_id ? () => onOpenFtm(ligne.ftm_id) : onEdit ? () => onEdit(ligne) : null

  const montantInCol = (targetCat) =>
    cat === targetCat && ligne.montant_ht !== 0 ? (
      <span style={{ color: montantColor(ligne.montant_ht, cat), fontWeight: 500, textDecoration: isRefuse ? 'line-through' : 'none' }}>
        {ligne.montant_ht > 0 ? '+' : ''}{euro(ligne.montant_ht)}
      </span>
    ) : <span style={{ color: 'rgba(0,0,0,0.15)' }}>—</span>

  return (
    <div
      data-ligne-id={ligne.id}
      style={{
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '6px 14px',
        backgroundColor: hovered ? '#FAFAFA' : '#FAFAF9',
        opacity: isRefuse ? 0.65 : 1,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* La désignation s'affiche en entier, sur plusieurs lignes s'il le faut,
          et prend aussi la colonne Entreprise, vide pour une ligne */}
      <div style={{ flex: C.des + C.ent, paddingLeft: 18, display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 3, minWidth: 0 }}>
        {ligne.ftm_id && (
          <button
            onClick={() => onOpenFtm(ligne.ftm_id)}
            title={`Voir la FTM-${String(ligne.ftm_numero).padStart(3, '0')}`}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
              height: 20, padding: ligne.ftm_numero != null ? '0 6px' : 0,
              width: ligne.ftm_numero != null ? 'auto' : 20,
              fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap',
              borderRadius: 3,
              border: '0.5px solid rgba(0,0,0,0.12)',
              background: 'rgba(232,96,44,0.10)',
              color: '#E8602C',
              cursor: 'pointer',
              flexShrink: 0,
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = '#E8602C'
              e.currentTarget.style.color = '#fff'
              e.currentTarget.style.borderColor = '#E8602C'
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = 'rgba(232,96,44,0.10)'
              e.currentTarget.style.color = '#E8602C'
              e.currentTarget.style.borderColor = 'rgba(0,0,0,0.12)'
            }}
          >
            <IconeFtm size={16} />
            {ligne.ftm_numero != null && `FTM-${String(ligne.ftm_numero).padStart(3, '0')}`}
          </button>
        )}
        {ouvrir ? (
          <button type="button" onClick={ouvrir}
            title={[ligne.commentaire, ligne.ftm_id ? 'Ouvrir la fiche' : 'Modifier la ligne'].filter(Boolean).join(' — ')}
            className="financier-nom-ligne"
            style={{
              fontSize: 12, color: '#1F1B17', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.4,
              background: 'none', border: 'none', padding: 0, minHeight: 0, cursor: 'pointer', textAlign: 'left',
              textDecoration: isRefuse ? 'line-through' : 'none', font: 'inherit', minWidth: 0,
            }}>
            {ligne.intitule}
          </button>
        ) : (
          <span title={ligne.commentaire ?? undefined} style={{ fontSize: 12, color: '#1F1B17', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.4, minWidth: 0, textDecoration: isRefuse ? 'line-through' : 'none' }}>
            {ligne.intitule}
          </span>
        )}
        <MenuStatut ligne={ligne} onChanger={onChangerStatut} />
        {(ligne.numero_avenant || ligne.date_devis) && (
          <span style={{ fontSize: 10, color: '#9C9591', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {[
              ligne.numero_avenant ? `Av. n°${ligne.numero_avenant}` : null,
              ligne.date_devis ? `devis du ${new Date(`${ligne.date_devis}T00:00:00`).toLocaleDateString('fr-FR')}` : null,
            ].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
      <div style={{ flex: C.ale, textAlign: 'right', fontSize: 12 }}>{montantInCol('aleas')}</div>
      <div style={{ flex: C.ada, textAlign: 'right', fontSize: 12 }}>{montantInCol('adaptation_moe')}</div>
      <div style={{ flex: C.mo,  textAlign: 'right', fontSize: 12 }}>{montantInCol('demande_mo')}</div>
      <div style={{ flex: C.ht }} />
      <div style={{ flex: C.pct }} />
      <div style={{ flex: C.ttc }} />
      <div style={{ flex: C.act, display: 'flex', justifyContent: 'flex-end', gap: 4, opacity: hovered ? 1 : 0, transition: 'opacity 0.1s', visibility: onDelete ? 'visible' : 'hidden' }}>
        {/* La ligne d'une FTM se modifie et se supprime par sa fiche : la
            toucher directement la désaccorderait de la fiche */}
        <button onClick={() => (ligne.ftm_id ? onOpenFtm(ligne.ftm_id) : onEdit(ligne))}
          title={ligne.ftm_id ? 'Modifier la fiche' : 'Modifier la ligne'}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)', padding: 2, borderRadius: 3 }}>
          <Pencil size={12} />
        </button>
        <button onClick={() => onDelete(ligne)}
          title={ligne.ftm_id ? 'Supprimer la fiche' : 'Supprimer la ligne'}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', padding: 2, borderRadius: 3 }}>
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  )
}

function LotSection({ lot, filter, onAdd, onEdit, onDelete, onOpenFtm, onChangerStatut, affaireId, navigate }) {
  // Marché de base non renseigné : le lot reste une invitation à le saisir,
  // mais ses lignes s'affichent quand même — une FTM rattachée à ce lot
  // comptait dans les totaux sans apparaître nulle part.
  if (!lot.marche_base_ht) {
    return (
      <div data-lot-id={lot.id} style={{ marginBottom: 8, backgroundColor: 'white', borderRadius: 2, overflow: 'hidden', scrollMarginTop: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px' }}>
          <span style={{ flex: 1, fontSize: 12, color: '#9C9591', fontStyle: 'italic' }}>
            {lot.sansLot ? lot.nom : libelleNumeroLot(lot)}
          </span>
          {lot.lignes.length > 0 && (
            <span style={{ fontSize: 11, fontWeight: 500, color: '#E8602C', whiteSpace: 'nowrap' }}>
              {lot.total_supplements_ht > 0 ? '+' : ''}{euro(lot.total_supplements_ht)}
            </span>
          )}
          {lot.sansLot ? (
            <span style={{ fontSize: 11, color: '#9C9591', whiteSpace: 'nowrap' }}>
              À rattacher à un lot depuis la fiche
            </span>
          ) : (
            <button
              onClick={() => navigate(`/affaires/${affaireId}/lots-entreprises`)}
              style={{ fontSize: 11, color: '#2A8A4E', background: 'none', border: 'none', cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              Marché non renseigné — configurer dans Entreprises &amp; Lots →
            </button>
          )}
          {!lot.sansLot && onAdd && <BoutonAjouter onClick={() => onAdd(lot.id)} />}
        </div>
        {lot.lignes.map(ligne => (
          <LigneRow key={ligne.id} ligne={ligne} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} onChangerStatut={onChangerStatut} />
        ))}
      </div>
    )
  }

  const hasVisibleLines = filter === 'all'
    ? lot.lignes.length > 0
    : lot.lignes.some(l => l.statut === filter)

  return (
    <div data-lot-id={lot.id} style={{ marginBottom: 8, backgroundColor: 'white', borderRadius: 2, overflow: 'hidden', scrollMarginTop: 12 }}>
      {/* Ligne marché de base */}
      <Row bg="#FAFDF7">
        <Cel flex={C.des} bold clip>{libelleNumeroLot(lot)}</Cel>
        <Cel flex={C.ent} muted clip>{lot.entreprise?.raison_sociale ?? '—'}</Cel>
        <Cel flex={C.ale} right muted>—</Cel>
        <Cel flex={C.ada} right muted>—</Cel>
        <Cel flex={C.mo}  right muted>—</Cel>
        <Cel flex={C.ht}  right bold>{euro(lot.marche_base_ht)}</Cel>
        <Cel flex={C.pct} right muted>base</Cel>
        <Cel flex={C.ttc} right muted>
          {euro(lot.marche_base_ttc)}
          {lot.taux_tva_propre != null && <span style={{ display: 'block', fontSize: 10 }}>TVA {libelleTva(lot.taux_tva)}</span>}
        </Cel>
        <div style={{ flex: C.act, display: 'flex', justifyContent: 'flex-end' }}>
          {onAdd && <BoutonAjouter onClick={() => onAdd(lot.id)} />}
        </div>
      </Row>

      {/* Sous-traitants déclarés (Entreprises & Lots) */}
      {lot.sous_traitants?.length > 0 && (
        <div style={{ padding: '4px 14px 6px 32px', fontSize: 11, color: '#5E5854', backgroundColor: '#FAFDF7' }}>
          {lot.sous_traitants.map(st => (
            <div key={st.id}>
              <span style={{ color: '#9C9591' }}>Sous-traitant : </span>
              <span style={{ fontWeight: 500 }}>{st.nom}</span>
              {[
                st.montant_ht != null ? `${euro(st.montant_ht) ?? '0 €'} sous-traités` : null,
                st.facture_cumule_ht != null ? `${euro(st.facture_cumule_ht) ?? '0 €'} facturés` : null,
                st.prestations,
                st.paiement_direct ? 'paiement direct' : null,
              ].filter(Boolean).map(t => ` · ${t}`).join('')}
            </div>
          ))}
        </div>
      )}

      {/* Lignes supplémentaires */}
      {lot.lignes.map(ligne => (
        <LigneRow key={ligne.id} ligne={ligne} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} onChangerStatut={onChangerStatut} />
      ))}

      {/* Sous-total */}
      {hasVisibleLines && (
        <Row bg="rgba(42,138,78,0.12)" border>
          <Cel flex={C.des} indent color="#2A8A4E" bold>Sous-total Lot {numeroLot(lot)}</Cel>
          <Cel flex={C.ent} />
          <Cel flex={C.ale} right bold color={lot.total_aleas_ht ? '#E8602C' : 'var(--jga-beige)'}>
            {lot.total_aleas_ht ? `+${euro(lot.total_aleas_ht)}` : '—'}
          </Cel>
          <Cel flex={C.ada} right bold color={montantColor(lot.total_adaptation_ht, 'adaptation_moe')}>
            {lot.total_adaptation_ht ? (lot.total_adaptation_ht > 0 ? '+' : '') + euro(lot.total_adaptation_ht) : '—'}
          </Cel>
          <Cel flex={C.mo} right bold color="#1B3A5C">
            {lot.total_mo_ht ? (lot.total_mo_ht > 0 ? '+' : '') + euro(lot.total_mo_ht) : '—'}
          </Cel>
          <Cel flex={C.ht} right bold color="#2A8A4E">{euro(lot.total_lot_ht)}</Cel>
          <Cel flex={C.pct} right bold color={colorDelta(lot.delta_pct)}>
            {lot.delta_pct ? pct(lot.delta_pct) : '—'}
          </Cel>
          <Cel flex={C.ttc} right muted>{euro(lot.total_lot_ttc)}</Cel>
          <div style={{ flex: C.act }} />
        </Row>
      )}
    </div>
  )
}

// ─── Ligne totaux ─────────────────────────────────────────────────────────────

function TotalsRow({ totaux }) {
  const { marches_base_ht, total_aleas_ht, total_adaptation_ht, total_mo_ht, total_general_ht, total_general_ttc, delta_pct } = totaux
  return (
    <div style={{
      display: 'flex', gap: 4, padding: '10px 14px',
      backgroundColor: 'white', borderTop: '1.5px solid rgba(0,0,0,0.1)',
      flexShrink: 0,
    }}>
      <div style={{ flex: C.des, fontSize: 12, fontWeight: 500, color: '#1F1B17' }}>TOTAL GÉNÉRAL</div>
      <div style={{ flex: C.ent }} />
      <div style={{ flex: C.ale, textAlign: 'right', fontSize: 13, fontWeight: 500, color: '#E8602C' }}>
        {total_aleas_ht ? `+${euro(total_aleas_ht)}` : '—'}
      </div>
      <div style={{ flex: C.ada, textAlign: 'right', fontSize: 13, fontWeight: 500, color: montantColor(total_adaptation_ht, 'adaptation_moe') }}>
        {total_adaptation_ht ? (total_adaptation_ht > 0 ? '+' : '') + euro(total_adaptation_ht) : '—'}
      </div>
      <div style={{ flex: C.mo, textAlign: 'right', fontSize: 13, fontWeight: 500, color: '#1B3A5C' }}>
        {total_mo_ht ? (total_mo_ht > 0 ? '+' : '') + euro(total_mo_ht) : '—'}
      </div>
      <div style={{ flex: C.ht, textAlign: 'right', fontSize: 14, fontWeight: 500, color: colorDelta(delta_pct) }}>
        {euro(total_general_ht) ?? '—'}
      </div>
      <div style={{ flex: C.pct, textAlign: 'right', fontSize: 13, fontWeight: 500, color: colorDelta(delta_pct) }}>
        {marches_base_ht > 0 ? pct(delta_pct) : '—'}
      </div>
      <div style={{ flex: C.ttc, textAlign: 'right', fontSize: 12, color: '#5E5854' }}>
        {euro(total_general_ttc)}
      </div>
      <div style={{ flex: C.act }} />
    </div>
  )
}

// ─── Module principal ─────────────────────────────────────────────────────────

// En lecture seule (affaire dont on n'est pas collaborateur) : le tableau et
// les fiches se consultent, aucun bouton ne modifie.
export default function FinancierChantierModule({ lectureSeule = false, peutModifierFiche = true }) {
  const { affaireId } = useParams()
  const navigate = useNavigate()
  const { affaire, loading: affaireLoading } = useAffaire(affaireId)
  const {
    tableau, suivi, situationsDisponibles, loading: tableauLoading, addLigne, updateLigne, deleteLigne, refetch: refetchFinancier,
    ajouterSituation, modifierSituation, supprimerSituation, ecrireCase, modifierMarche,
  } = useSuiviFinancier(affaireId, affaire)
  const { lots, totaux } = tableau
  const { ftms, createFtm, updateFtm, deleteFtm } = useFtm(affaireId)
  const loading = affaireLoading || tableauLoading

  const [filter, setFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingLigne, setEditingLigne] = useState(null)
  const [defaultLotId, setDefaultLotId] = useState(null)
  const [editAffaireOpen, setEditAffaireOpen] = useState(false)
  const [exportPdfOuvert, setExportPdfOuvert] = useState(false)
  // Fiche ouverte : son id, 'nouvelle', ou celle demandée par l'adresse
  // (?ftm=… depuis une remarque de CR ou une réserve d'OPR). L'adresse est lue
  // à chaque rendu : la fiche n'est connue qu'une fois les FTM chargées.
  const [params, setParams] = useSearchParams()
  const [ftmEditId, setFtmEditId] = useState(null)
  const ftmOuverteId = ftmEditId ?? params.get('ftm')
  const ftmToEdit = ftmOuverteId && ftmOuverteId !== 'nouvelle' ? ftms?.find(f => f.id === ftmOuverteId) ?? null : null
  const ftmFenetre = ftmOuverteId === 'nouvelle' || !!ftmToEdit
  const [ftmASupprimer, setFtmASupprimer] = useState(null)
  const [erreurSuppression, setErreurSuppression] = useState(null)
  const lotsReels = lots.filter(l => !l.sansLot)
  // Onglet ouvert, gardé dans l'adresse (un rechargement y ramène)
  const onglet = ['situations', 'fin'].includes(params.get('onglet')) ? params.get('onglet') : 'marches'
  const changerOnglet = (id) => setParams(p => {
    const q = new URLSearchParams(p)
    if (id === 'marches') q.delete('onglet'); else q.set('onglet', id)
    return q
  }, { replace: true })

  const tva = affaire?.taux_tva ?? 1.20
  const seuilPct = affaire?.seuil_aleas_pct ?? 5

  const handleAdd = (lotId) => {
    setEditingLigne(null)
    setDefaultLotId(lotId ?? lots[0]?.id ?? null)
    setModalOpen(true)
  }

  const handleEdit = (ligne) => {
    setEditingLigne(ligne)
    setDefaultLotId(ligne.lot_id)
    setModalOpen(true)
  }

  const handleDelete = async (ligne) => {
    if (ligne.ftm_id) {
      const fiche = ftms.find(f => f.id === ligne.ftm_id)
      if (fiche) { setFtmASupprimer(fiche); return }
    }
    if (!window.confirm('Supprimer cette ligne ?')) return
    await deleteLigne(ligne.id)
  }

  const handleSave = async (data) => {
    if (editingLigne) await updateLigne(editingLigne.id, data)
    else await addLigne(data)
    setModalOpen(false)
    montrerLot(data.lot_id, editingLigne?.id)
  }

  // Après un enregistrement, la liste se recentre sur le lot touché — une
  // ligne ajoutée depuis le bouton du haut peut viser un lot hors de vue.
  // Demandé ici, fait après le rendu qui contient la nouvelle ligne.
  const liste = useRef(null)
  const [lotAMontrer, setLotAMontrer] = useState(null)
  const montrerLot = (lotId, ligneId = null) => { if (lotId) setLotAMontrer({ lotId, ligneId }) }
  useLayoutEffect(() => {
    if (!lotAMontrer || !liste.current) return
    const lot = liste.current.querySelector(`[data-lot-id="${CSS.escape(lotAMontrer.lotId)}"]`)
    if (!lot) return
    // Un lot plus haut que la liste : centré, il cacherait la ligne touchée.
    // On montre alors la ligne modifiée, ou la fin du lot (une ligne ajoutée
    // s'y range).
    if (lot.offsetHeight <= liste.current.clientHeight) {
      lot.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
    const ligne = lotAMontrer.ligneId
      ? lot.querySelector(`[data-ligne-id="${CSS.escape(lotAMontrer.ligneId)}"]`)
      : null
    if (ligne) ligne.scrollIntoView({ block: 'center', behavior: 'smooth' })
    else lot.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [lotAMontrer, tableau])

  // Statut changé depuis l'étiquette : la ligne, ou la décision de sa fiche
  const [erreurStatut, setErreurStatut] = useState(null)
  const changerStatut = async (ligne, statut) => {
    setErreurStatut(null)
    if (ligne.ftm_id) {
      const decision = { avenant_signe: 'accepte', refuse: 'renonce', en_attente: 'en_attente' }[statut]
      if (!decision) return
      const fiche = ftms.find(f => f.id === ligne.ftm_id)
      const champs = { decision }
      // Une décision prise a sa date : celle du jour si la fiche n'en avait pas
      if (decision !== 'en_attente' && !fiche?.date_decision) champs.date_decision = new Date().toLocaleDateString('sv-SE')
      try {
        await updateFtm(ligne.ftm_id, champs)
        await refetchFinancier()
      } catch (err) {
        setErreurStatut(err?.message ?? 'La décision n’a pas pu être enregistrée.')
      }
      return
    }
    const { error } = await updateLigne(ligne.id, { statut })
    if (error) setErreurStatut(error.message ?? 'Le statut n’a pas pu être enregistré.')
  }

  const exporterExcel = () => exporterSuiviFinancierExcel({ affaire, tableau, suivi })
  // Stable : la fenêtre s'abonne à Échap avec elle
  const fermerExportPdf = useCallback(() => setExportPdfOuvert(false), [])

  const handleSaveAffaire = async (data) => {
    await supabase.from('affaires').update(data).eq('id', affaireId)
    setEditAffaireOpen(false)
  }

  const handleOpenFtm = (ftmId) => setFtmEditId(ftmId)

  const fermerFtm = () => {
    setFtmEditId(null)
    if (params.get('ftm')) setParams(p => { const q = new URLSearchParams(p); q.delete('ftm'); return q }, { replace: true })
  }

  // La fiche et sa ligne s'écrivent ensemble (useFtm) ; le tableau est relu
  // pour que le lot monte ou descende aussitôt
  const enregistrerFtm = async (data) => {
    const fiche = ftmToEdit ? await updateFtm(ftmToEdit.id, data) : await createFtm(data)
    await refetchFinancier()
    montrerLot(fiche?.lot_id ?? data.lot_id, fiche?.ligne_financiere_id)
    return fiche
  }
  const enregistrerEtExporterFtm = async (data) => {
    const fiche = await enregistrerFtm(data)
    if (fiche && affaire) generateFtmPdf(fiche, affaire, { autoPrint: true })
  }

  const supprimerFtm = async () => {
    try {
      await deleteFtm(ftmASupprimer.id)
      setFtmASupprimer(null)
      await refetchFinancier()
    } catch (err) {
      console.error(err)
      setErreurSuppression(err?.message ?? 'La fiche n’a pas pu être supprimée.')
    }
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{ borderColor: 'var(--jga-green-light)', borderTopColor: 'var(--jga-green)' }} />
      </div>
    )
  }

  const aleaAlert = (totaux.alea_budget_pct ?? 0) > seuilPct && (totaux.marches_base_ht ?? 0) > 0

  const nbLignes = lots.reduce((n, l) => n + l.lignes.length, 0)
  const nbSituations = suivi.colonnes.length
  const dgdRecus = suivi.lignes.filter(l => l.dgd_ht !== null).length
  const ongletsResumes = [
    {
      id: 'marches', libelle: 'Marchés et travaux supplémentaires',
      resume: `${lotsReels.length} lot${lotsReels.length > 1 ? 's' : ''} · ${nbLignes} travau${nbLignes > 1 ? 'x' : ''} supplémentaire${nbLignes > 1 ? 's' : ''}`,
    },
    {
      id: 'situations', libelle: 'Situations',
      resume: !situationsDisponibles ? 'Migration 086 à passer'
        : nbSituations === 0 ? 'Aucune situation'
          : `${nbSituations} situation${nbSituations > 1 ? 's' : ''} · ${formatPourcent(suivi.totaux.pct)} facturé`,
    },
    {
      id: 'fin', libelle: 'Fin de chantier',
      resume: !situationsDisponibles ? 'Migration 086 à passer'
        : `DGD reçus : ${dgdRecus} / ${suivi.lignes.length}`,
    },
  ]

  return (
    <>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          .financial-module, .financial-module * { visibility: visible; }
          .financial-module { position: absolute; left: 0; top: 0; width: 100%; height: auto; overflow: visible; }
          .no-print { display: none !important; }
          .print-header { display: block !important; }
        }
        .print-header { display: none; }
        .financier-nom-ligne:hover { text-decoration: underline !important; }
      `}</style>

      <div className="financial-module" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', backgroundColor: '#FAF7F2' }}>

        {/* Print header */}
        <div className="print-header" style={{ padding: '0 0 12px', borderBottom: '1px solid #e5e7eb', marginBottom: 12 }}>
          <p style={{ fontSize: 11, color: '#9C9591' }}>{affaire?.code_affaire}</p>
          <h1 style={{ fontSize: 16, fontWeight: 500 }}>Tableau des plus et moins-values — {affaire?.nom}</h1>
          <p style={{ fontSize: 11, color: '#9C9591' }}>MO : {affaire?.moa_nom} · Exporté le {new Date().toLocaleDateString('fr-FR')}</p>
        </div>

        {/* Bandeau totaux */}
        <Bandeau totaux={totaux} affaire={affaire} />

        {/* Bandeau paramètres */}
        <div className="no-print" style={{
          backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)',
          padding: '8px 20px', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0,
        }}>
          <span style={{ fontSize: 11, color: '#9C9591' }}>Paramètres de l'affaire :</span>
          <span style={{ fontSize: 11, color: '#9C9591' }}>TVA par défaut :</span>
          <span style={{ fontSize: 11, fontWeight: 500, color: '#1F1B17' }}>{formatTvaPct(tva)}</span>
          <span style={{ fontSize: 11, color: 'rgba(0,0,0,0.2)', margin: '0 4px' }}>·</span>
          <span style={{ fontSize: 11, color: '#9C9591' }}>Seuil aléas contractuels :</span>
          <span style={{ fontSize: 11, fontWeight: 500, color: '#1F1B17' }}>{seuilPct} %</span>
          <div style={{ flex: 1 }} />
          {/* Paramètres = champs de la fiche : responsable ou administrateur */}
          {!lectureSeule && peutModifierFiche && <button
            onClick={() => setEditAffaireOpen(true)}
            style={{ fontSize: 11, color: 'var(--jga-orange)', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            Modifier →
          </button>}
        </div>

        {/* Alerte aléas */}
        {aleaAlert && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '10px 20px', backgroundColor: '#FEF3C7',
            borderBottom: '0.5px solid rgba(0,0,0,0.06)', flexShrink: 0,
          }}>
            <AlertTriangle size={14} style={{ color: '#92400E', flexShrink: 0 }} />
            <p style={{ fontSize: 12, color: '#92400E' }}>
              Les aléas chantier dépassent le seuil contractuel de {seuilPct} % (actuellement {totaux.alea_budget_pct?.toFixed(1)} %). Un avenant au contrat peut être nécessaire.
            </p>
          </div>
        )}

        {/* Onglets : trois grandes cartes, chacune avec son résumé */}
        <div className="no-print" role="tablist" style={{
          display: 'flex', gap: 8, padding: '12px 20px 0', backgroundColor: 'white',
          borderBottom: '1px solid var(--affaire-accent, #2A8A4E)', flexShrink: 0,
        }}>
          {ongletsResumes.map(({ id, libelle, resume }) => {
            const actif = onglet === id
            return (
              <button key={id} type="button" role="tab" aria-selected={actif} onClick={() => changerOnglet(id)}
                style={{
                  flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2,
                  padding: '10px 16px 9px', cursor: 'pointer', textAlign: 'left', marginBottom: -1,
                  borderRadius: '3px 3px 0 0',
                  border: actif ? '1px solid var(--affaire-accent, #2A8A4E)' : '0.5px solid rgba(0,0,0,0.10)',
                  borderTop: actif ? '3px solid var(--affaire-accent, #2A8A4E)' : '0.5px solid rgba(0,0,0,0.10)',
                  borderBottom: actif ? '1px solid #FAF7F2' : '1px solid var(--affaire-accent, #2A8A4E)',
                  backgroundColor: actif ? '#FAF7F2' : 'white',
                }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: actif ? 'var(--affaire-accent, #2A8A4E)' : '#5E5854' }}>{libelle}</span>
                <span style={{ fontSize: 11, color: '#9C9591', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{resume}</span>
              </button>
            )
          })}
        </div>

        {/* Barre d'actions + filtres */}
        <div className="no-print" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 20px', backgroundColor: '#FAF7F2', flexShrink: 0, gap: 12,
        }}>
          {/* Filtre par statut */}
          <div style={{ visibility: onglet === 'marches' ? 'visible' : 'hidden' }}>
            <BoutonFiltre filtre={filter} onChange={setFilter} />
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 8 }}>
            {/* L'export reste ; ajouter une ligne ou une fiche, non */}
            <button
              onClick={() => setExportPdfOuvert(true)}
              title="Choisir les onglets, le format et les informations, avec un aperçu"
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '6px 12px', borderRadius: 2,
                border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: 'white',
                color: '#5E5854', fontSize: 12, cursor: 'pointer',
              }}
            >
              <FileDown size={13} /> Export PDF
            </button>
            <button
              onClick={exporterExcel}
              disabled={lotsReels.length === 0}
              title="Tableau au format de l'agence, à envoyer au maître d'ouvrage"
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '6px 12px', borderRadius: 2,
                border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: 'white',
                color: '#5E5854', fontSize: 12, cursor: 'pointer', opacity: lotsReels.length === 0 ? 0.5 : 1,
              }}
            >
              <FileSpreadsheet size={13} /> Export Excel
            </button>
            {!lectureSeule && onglet === 'marches' && <>
            <button
              onClick={() => handleAdd(null)}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '6px 12px', borderRadius: 2,
                border: '0.5px solid rgba(42,138,78,0.5)', backgroundColor: 'white',
                color: '#2A8A4E', fontSize: 12, fontWeight: 500, cursor: 'pointer',
              }}
            >
              <Plus size={13} /> Ajouter une ligne
            </button>
            <button
              onClick={() => setFtmEditId('nouvelle')}
              disabled={lotsReels.length === 0}
              title={lotsReels.length === 0 ? 'Configurez d’abord les lots dans Entreprises & Lots' : undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '6px 14px', borderRadius: 2,
                border: 'none', backgroundColor: '#E8602C',
                color: 'white', fontSize: 12, fontWeight: 500,
                cursor: lotsReels.length === 0 ? 'default' : 'pointer', opacity: lotsReels.length === 0 ? 0.5 : 1,
              }}
            >
              <IconeFtm size={16} /> Éditer une fiche de travaux modificatifs
            </button>
            </>}
          </div>
        </div>

        {onglet !== 'marches' && !situationsDisponibles && (
          <p style={{ padding: 24, fontSize: 13, color: '#5E5854' }}>
            Cet onglet demande la migration 086 dans Supabase (situations de travaux, sous-traitants, DGD).
          </p>
        )}
        {onglet === 'situations' && situationsDisponibles && (
          <OngletSituations
            suivi={suivi}
            tvaAffaire={tva}
            lectureSeule={lectureSeule}
            ajouterSituation={ajouterSituation}
            modifierSituation={modifierSituation}
            supprimerSituation={supprimerSituation}
            ecrireCase={ecrireCase}
          />
        )}
        {onglet === 'fin' && situationsDisponibles && (
          <OngletFinChantier suivi={suivi} lectureSeule={lectureSeule} modifierMarche={modifierMarche} />
        )}

        {/* Table */}
        {onglet === 'marches' && <>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', margin: '0 0 0 0' }}>
          <TableHeader tva={tva} />
          {erreurStatut && (
            <p role="alert" style={{ margin: 0, padding: '8px 20px', fontSize: 12, color: '#B8412C', backgroundColor: '#FDF2EF' }}>
              {erreurStatut}
            </p>
          )}
          <div ref={liste} style={{ flex: 1, overflowY: 'auto', padding: '12px 6px' }}>
            {lots.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 200, color: '#9C9591' }}>
                <IconeFinancierChantier size={36} style={{ marginBottom: 10, opacity: 0.3 }} />
                <p style={{ fontSize: 13 }}>Aucun lot — configurez d'abord les lots dans Entreprises &amp; Lots</p>
              </div>
            ) : (
              lots.map(lot => (
                <LotSection
                  key={lot.id}
                  lot={lot}
                  filter={filter}
                  onAdd={lectureSeule ? undefined : handleAdd}
                  onEdit={lectureSeule ? undefined : handleEdit}
                  onDelete={lectureSeule ? undefined : handleDelete}
                  onOpenFtm={handleOpenFtm}
                  onChangerStatut={lectureSeule ? undefined : changerStatut}
                  affaireId={affaireId}
                  navigate={navigate}
                />
              ))
            )}
          </div>
        </div>

        {/* Totaux sticky */}
        {lots.length > 0 && <TotalsRow totaux={totaux} />}
        </>}
      </div>

      {modalOpen && (
        <LigneModal
          lots={lots}
          editingLigne={editingLigne}
          defaultLotId={defaultLotId}
          onSave={handleSave}
          onClose={() => setModalOpen(false)}
          tva={tva}
        />
      )}

      <ExportFinancierModal
        open={exportPdfOuvert}
        onClose={fermerExportPdf}
        affaire={affaire}
        tableau={tableau}
        suivi={suivi}
        situationsDisponibles={situationsDisponibles}
        onExportExcel={lotsReels.length > 0 ? () => { exporterExcel(); fermerExportPdf() } : undefined}
      />

      {editAffaireOpen && affaire && (
        <AffaireFormModal
          affaire={affaire}
          onSave={handleSaveAffaire}
          onClose={() => setEditAffaireOpen(false)}
          scrollToSection="financier"
        />
      )}

      {ftmFenetre && (
        <FtmFormModal
          open
          ftm={ftmToEdit}
          affaire={affaire}
          lots={lotsReels}
          onClose={fermerFtm}
          onSave={enregistrerFtm}
          onSaveAndExport={enregistrerEtExporterFtm}
          lectureSeule={lectureSeule}
        />
      )}

      {ftmASupprimer && (
        <ModaleConfirmation
          danger
          titre={`Supprimer la fiche ${referenceFtm(ftmASupprimer.numero)} ?`}
          texte="La fiche et sa ligne du suivi financier seront retirées ensemble. Cette suppression est définitive."
          details={
            <>
              <p style={{ margin: 0, fontWeight: 500 }}>{ftmASupprimer.description || 'Travaux modificatifs'}</p>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#5E5854' }}>
                {[
                  lotsReels.find(l => l.id === ftmASupprimer.lot_id)?.nom,
                  ftmASupprimer.montant_travaux_ht ? `${ftmASupprimer.montant_travaux_ht > 0 ? '+' : ''}${euro(ftmASupprimer.montant_travaux_ht)} HT` : 'Montant non renseigné',
                ].filter(Boolean).join(' · ')}
              </p>
              {erreurSuppression && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: '#B8412C' }}>{erreurSuppression}</p>}
            </>
          }
          libelle="Supprimer la fiche"
          onConfirmer={supprimerFtm}
          onAnnuler={() => { setFtmASupprimer(null); setErreurSuppression(null) }}
        />
      )}
    </>
  )
}
