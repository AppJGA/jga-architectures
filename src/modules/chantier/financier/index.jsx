import { useCallback, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, FileDown, X, AlertTriangle, FileSpreadsheet } from 'lucide-react'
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
import { libelleTva } from './situationsLogique'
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

// ─── Lot section ──────────────────────────────────────────────────────────────

function LigneRow({ ligne, filter, onEdit, onDelete, onOpenFtm }) {
  const [hovered, setHovered] = useState(false)
  if (filter !== 'all' && ligne.statut !== filter) return null

  const isRefuse = ligne.statut === 'refuse'
  const st = STATUT[ligne.statut]
  const cat = ligne.categorie

  const montantInCol = (targetCat) =>
    cat === targetCat && ligne.montant_ht !== 0 ? (
      <span style={{ color: montantColor(ligne.montant_ht, cat), fontWeight: 500 }}>
        {ligne.montant_ht > 0 ? '+' : ''}{euro(ligne.montant_ht)}
      </span>
    ) : <span style={{ color: 'rgba(0,0,0,0.15)' }}>—</span>

  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 4,
        padding: '6px 14px',
        backgroundColor: hovered ? '#FAFAFA' : '#FAFAF9',
        textDecoration: isRefuse ? 'line-through' : 'none',
        opacity: isRefuse ? 0.65 : 1,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={{ flex: C.des, paddingLeft: 18, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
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
        <span title={ligne.commentaire ?? undefined} style={{ fontSize: 12, color: '#1F1B17', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {ligne.intitule}
        </span>
        <span style={{ fontSize: 10, fontWeight: 500, backgroundColor: st.bg, color: st.color, borderRadius: 3, padding: '1px 7px', whiteSpace: 'nowrap', flexShrink: 0 }}>
          {st.label}
        </span>
        {(ligne.numero_avenant || ligne.date_devis) && (
          <span style={{ fontSize: 10, color: '#9C9591', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {[
              ligne.numero_avenant ? `Av. n°${ligne.numero_avenant}` : null,
              ligne.date_devis ? `devis du ${new Date(`${ligne.date_devis}T00:00:00`).toLocaleDateString('fr-FR')}` : null,
            ].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
      <div style={{ flex: C.ent }} />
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

function LotSection({ lot, filter, onAdd, onEdit, onDelete, onOpenFtm, affaireId, navigate }) {
  // Marché de base non renseigné : le lot reste une invitation à le saisir,
  // mais ses lignes s'affichent quand même — une FTM rattachée à ce lot
  // comptait dans les totaux sans apparaître nulle part.
  if (!lot.marche_base_ht) {
    return (
      <div style={{ marginBottom: 8, backgroundColor: 'white', borderRadius: 2, overflow: 'hidden' }}>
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
          {!lot.sansLot && onAdd && <button
            onClick={() => onAdd(lot.id)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2A8A4E', padding: 2, borderRadius: 3 }}
            title="Ajouter une ligne"
          >
            <Plus size={14} />
          </button>}
        </div>
        {lot.lignes.map(ligne => (
          <LigneRow key={ligne.id} ligne={ligne} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} />
        ))}
      </div>
    )
  }

  const hasVisibleLines = filter === 'all'
    ? lot.lignes.length > 0
    : lot.lignes.some(l => l.statut === filter)

  return (
    <div style={{ marginBottom: 8, backgroundColor: 'white', borderRadius: 2, overflow: 'hidden' }}>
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
          {onAdd && <button
            onClick={() => onAdd(lot.id)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2A8A4E', padding: 2, borderRadius: 3 }}
            title="Ajouter une ligne"
          >
            <Plus size={14} />
          </button>}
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
        <LigneRow key={ligne.id} ligne={ligne} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} />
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

        {/* Onglets */}
        <div className="no-print" style={{ display: 'flex', padding: '0 20px', backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)', flexShrink: 0 }}>
          {[['marches', 'Marchés et travaux supplémentaires'], ['situations', 'Situations'], ['fin', 'Fin de chantier']].map(([id, libelle]) => (
            <button key={id} type="button" onClick={() => changerOnglet(id)}
              style={{
                padding: '10px 14px', fontSize: 13, border: 'none', background: 'none', cursor: 'pointer',
                borderBottom: `2px solid ${onglet === id ? 'var(--affaire-accent, #2A8A4E)' : 'transparent'}`,
                fontWeight: onglet === id ? 600 : 400, color: onglet === id ? '#1F1B17' : '#9C9591',
              }}>
              {libelle}
            </button>
          ))}
        </div>

        {/* Barre d'actions + filtres */}
        <div className="no-print" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 20px', backgroundColor: '#FAF7F2', flexShrink: 0, gap: 12,
        }}>
          {/* Filtres */}
          <div style={{ display: 'flex', gap: 4, visibility: onglet === 'marches' ? 'visible' : 'hidden' }}>
            {FILTERS.map(f => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                style={{
                  padding: '5px 12px', borderRadius: 3, fontSize: 11, fontWeight: 500,
                  border: filter === f.id ? '1.5px solid #2A8A4E' : '0.5px solid rgba(0,0,0,0.12)',
                  backgroundColor: filter === f.id ? 'rgba(42,138,78,0.12)' : 'white',
                  color: filter === f.id ? '#2A8A4E' : '#5E5854',
                  cursor: 'pointer',
                }}
              >
                {f.label}
              </button>
            ))}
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
          <div style={{ flex: 1, overflowY: 'auto', padding: '12px 6px' }}>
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
