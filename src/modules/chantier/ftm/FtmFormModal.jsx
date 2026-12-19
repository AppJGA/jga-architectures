import { useState, useEffect } from 'react'
import { payloadFtm, erreurFtm, sensMontant } from './payloadFtm'
import { categorieDeFtm } from './ligneFinanciereLogique'
import { DetailDevis } from '../financier/DetailDevis'
import { CATEGORIES, ROUGE_PLUS, VERT_MOINS } from '../financier/categoriesFinancier'
import { saisieDepuisDetail, postesDepuisMontants, lireSaisieDetail } from '../financier/detailDevisLogique'
import { ListPlus, X } from 'lucide-react'
import { libelleNumeroLot } from '../../../shared/lots/numeroLot'

const ORIGINE_OPTIONS = [
  { value: 'mo', label: 'Demande MO', emoji: '👤', color: CATEGORIES.demande_mo.texte },
  { value: 'moe', label: 'Adaptation MOE', emoji: '📐', color: CATEGORIES.adaptation_moe.texte },
  { value: 'aleas', label: 'Aléas', emoji: '⚡', color: CATEGORIES.aleas.texte },
]

const TYPE_DEMANDE_OPTIONS = [
  { value: 'ajout', label: 'Ajout' },
  { value: 'suppression', label: 'Suppression' },
  { value: 'modification', label: 'Modification' },
]

const MOTIVATION_OPTIONS = [
  { value: 'confort_usage', label: 'Confort / usage' },
  { value: 'esthetique', label: 'Esthétique' },
  { value: 'technique', label: 'Technique' },
  { value: 'autre', label: 'Autre' },
]

const DECISION_OPTIONS = [
  { value: 'en_attente', label: 'En attente' },
  { value: 'accepte', label: 'Accepté' },
  { value: 'renonce', label: 'Renoncé' },
]

function emptyForm() {
  return {
    origine: 'mo',
    lot_id: '',
    date_emission: new Date().toISOString().split('T')[0],
    reference_chantier: '',
    type_demande: '',
    description: '',
    motivation: '',
    motivation_autre: '',
    faisabilite_technique: null,
    impact_reglementaire: null,
    incidence_delai_valeur: '',
    incidence_delai_unite: 'jours',
    montant_travaux_ht: '',
    sens_montant: 'plus',
    postes: [],
    avaitDetail: false,
    montant_honoraires_ht: '',
    decision: 'en_attente',
    date_decision: '',
  }
}

function YesNoToggle({ value, onChange, name }) {
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      {[{ label: 'Oui', val: true }, { label: 'Non', val: false }].map(opt => (
        <button
          key={String(opt.val)}
          type="button"
          onClick={() => onChange(value === opt.val ? null : opt.val)}
          style={{
            padding: '4px 14px',
            borderRadius: 3,
            border: '1px solid',
            fontSize: 12,
            cursor: 'pointer',
            borderColor: value === opt.val ? (opt.val ? '#2A8A4E' : '#B8412C') : '#d1d5db',
            backgroundColor: value === opt.val ? (opt.val ? 'rgba(42,138,78,0.12)' : '#FEE2E2') : 'white',
            color: value === opt.val ? (opt.val ? '#3a6011' : '#991b1b') : '#5E5854',
            fontWeight: value === opt.val ? 600 : 400,
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

const inputStyle = {
  width: '100%',
  border: '1px solid #d1d5db',
  borderRadius: 3,
  padding: '6px 10px',
  fontSize: 12,
  outline: 'none',
  backgroundColor: 'white',
  color: '#1F1B17',
}

const labelStyle = {
  fontSize: 11,
  fontWeight: 500,
  color: '#5E5854',
  marginBottom: 4,
  display: 'block',
}

function FormRow({ label, children }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  )
}

export function FtmFormModal({ open, onClose, ftm, lots = [], lotParDefaut = null, affaire, onSave, onSaveAndExport, lectureSeule = false }) {
  const [form, setForm] = useState(emptyForm())
  const [saving, setSaving] = useState(false)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    if (!open) return
    if (ftm) {
      setForm({
        origine: ftm.origine ?? 'mo',
        lot_id: ftm.lot_id ?? '',
        date_emission: ftm.date_emission ?? new Date().toISOString().split('T')[0],
        reference_chantier: ftm.reference_chantier ?? '',
        type_demande: ftm.type_demande ?? '',
        description: ftm.description ?? '',
        motivation: ftm.motivation ?? '',
        motivation_autre: ftm.motivation_autre ?? '',
        faisabilite_technique: ftm.faisabilite_technique ?? null,
        impact_reglementaire: ftm.impact_reglementaire ?? null,
        incidence_delai_valeur: ftm.incidence_delai_valeur ?? '',
        incidence_delai_unite: ftm.incidence_delai_unite ?? 'jours',
        // Saisi sans signe : le sens dit s'il s'ajoute au marché ou s'en retire
        montant_travaux_ht: ftm.montant_travaux_ht != null ? Math.abs(ftm.montant_travaux_ht) : '',
        sens_montant: sensMontant(ftm.montant_travaux_ht),
        // Détail poste par poste (migration 099), vide si la fiche n'en a pas
        postes: saisieDepuisDetail({ detail: ftm.detail, categorie: categorieDeFtm(ftm.origine), montant_ht: ftm.montant_travaux_ht }),
        avaitDetail: !!ftm.detail,
        montant_honoraires_ht: ftm.montant_honoraires_ht ?? '',
        decision: ftm.decision ?? 'en_attente',
        date_decision: ftm.date_decision ?? '',
      })
    } else {
      setForm({ ...emptyForm(), lot_id: lotParDefaut ?? '' })
    }
  }, [open, ftm, lotParDefaut])

  if (!open) return null

  const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }))

  const tva = affaire?.taux_tva ?? 1.20
  const travHTNum = Number(form.montant_travaux_ht) || 0
  const honHTNum = Number(form.montant_honoraires_ht) || 0

  const detaille = form.postes.length > 0
  const categorie = categorieDeFtm(form.origine)
  const saisieDetail = detaille ? lireSaisieDetail(form.postes, categorie) : null
  const commencerDetail = () => set('postes', form.sens_montant === 'moins'
    ? postesDepuisMontants(0, form.montant_travaux_ht)
    : postesDepuisMontants(form.montant_travaux_ht, 0))
  // Sans poste, on revient au montant global, tel que le détail le donnait
  const changerPostes = (postes) => setForm(prev => (postes.length > 0 ? { ...prev, postes } : {
    ...prev, postes,
    montant_travaux_ht: saisieDetail?.totaux.net ? String(Math.abs(saisieDetail.totaux.net)) : '',
    sens_montant: sensMontant(saisieDetail?.totaux.net),
  }))

  const buildPayload = () => payloadFtm(form)

  const handleSubmit = async (withExport) => {
    const bloquant = erreurFtm(form)
    if (bloquant) { setErreur(bloquant); return }
    setSaving(true)
    setErreur(null)
    try {
      const payload = buildPayload()
      if (withExport) {
        await onSaveAndExport(payload)
      } else {
        await onSave(payload)
      }
      onClose()
    } catch (err) {
      // Sans cela, un refus de la base restait dans la console : la fenêtre ne
      // se fermait pas, sans dire pourquoi.
      console.error(err)
      setErreur(err?.message ?? 'La fiche n’a pas pu être enregistrée.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{
      position: 'fixed', inset: 0,
      backgroundColor: 'rgba(0,0,0,0.4)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 1000,
      padding: 24,
    }}>
      <div style={{
        backgroundColor: '#FAF7F2',
        borderRadius: 0,
        width: '100%',
        maxWidth: 680,
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
      }}>
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px',
          borderBottom: '0.5px solid rgba(0,0,0,0.1)',
          backgroundColor: '#FAF7F2',
          flexShrink: 0,
        }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: '#1F1B17', margin: 0 }}>
            {ftm ? `Modifier FTM-${String(ftm.numero).padStart(3, '0')}` : 'Nouvelle fiche de travaux modificatifs'}
          </h2>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body — en lecture seule, la fiche se lit sans se modifier */}
        {/* Le défilement est sur un bloc à part : un <fieldset> défilant laissait
            la fenêtre entière glisser, ses boutons avec, dès qu'un champ du bas
            prenait le curseur. */}
        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0 }}>
        <fieldset disabled={lectureSeule} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
          {/* Section interne */}
          <div style={{ padding: '16px 20px', backgroundColor: '#FAF7F2', borderBottom: '0.5px solid rgba(0,0,0,0.1)' }}>
            <p style={{ fontSize: 10, fontWeight: 600, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 12 }}>
              Informations internes
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <label style={labelStyle}>Origine</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {ORIGINE_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => set('origine', opt.value)}
                      style={{
                        flex: 1,
                        padding: '8px 6px',
                        borderRadius: 2,
                        border: '1.5px solid',
                        borderColor: form.origine === opt.value ? opt.color : '#d1d5db',
                        backgroundColor: form.origine === opt.value ? opt.color + '15' : 'white',
                        color: form.origine === opt.value ? opt.color : '#5E5854',
                        fontSize: 11,
                        fontWeight: form.origine === opt.value ? 600 : 400,
                        cursor: 'pointer',
                        textAlign: 'center',
                        transition: 'all 0.12s',
                      }}
                    >
                      <div style={{ fontSize: 16, marginBottom: 2 }}>{opt.emoji}</div>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label style={labelStyle}>Lot concerné *</label>
                <select
                  value={form.lot_id}
                  onChange={e => { set('lot_id', e.target.value); setErreur(null) }}
                  aria-invalid={!form.lot_id && !!erreur}
                  style={{ ...inputStyle, ...(!form.lot_id && erreur ? { border: '1px solid #B8412C' } : {}) }}
                >
                  <option value="">— Choisir le lot —</option>
                  {lots.map(l => (
                    <option key={l.id} value={l.id}>{libelleNumeroLot(l)}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Section formulaire */}
          <div style={{ padding: '16px 20px', backgroundColor: 'white' }}>
            <p style={{ fontSize: 10, fontWeight: 600, color: '#9C9591', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 16 }}>
              Formulaire
            </p>

            {/* En-tête formulaire */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <FormRow label="Date d'émission">
                <input type="date" value={form.date_emission} onChange={e => set('date_emission', e.target.value)} style={inputStyle} />
              </FormRow>
              <FormRow label="Référence chantier (optionnel)">
                <input type="text" value={form.reference_chantier} onChange={e => set('reference_chantier', e.target.value)} placeholder="ex. : Fax du 12/05/2025" style={inputStyle} />
              </FormRow>
            </div>

            <div style={{ height: '0.5px', backgroundColor: '#f0ece9', margin: '4px 0 16px' }} />

            {/* 1. Description */}
            <p style={{ fontSize: 12, fontWeight: 600, color: '#1F1B17', marginBottom: 10 }}>1. Description de la demande</p>
            <div style={{ display: 'flex', gap: 16, marginBottom: 10 }}>
              {TYPE_DEMANDE_OPTIONS.map(opt => (
                <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', color: '#1F1B17' }}>
                  <input
                    type="radio"
                    name="type_demande"
                    value={opt.value}
                    checked={form.type_demande === opt.value}
                    onChange={() => set('type_demande', opt.value)}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
            <FormRow label="Description précise de la demande">
              <textarea
                value={form.description}
                onChange={e => set('description', e.target.value)}
                rows={4}
                style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
                placeholder="Décrire la modification demandée..."
              />
            </FormRow>

            <div style={{ height: '0.5px', backgroundColor: '#f0ece9', margin: '4px 0 16px' }} />

            {/* 2. Motivation */}
            <p style={{ fontSize: 12, fontWeight: 600, color: '#1F1B17', marginBottom: 10 }}>2. Motivation de la demande</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginBottom: 10 }}>
              {MOTIVATION_OPTIONS.map(opt => (
                <label key={opt.value} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', color: '#1F1B17' }}>
                  <input
                    type="radio"
                    name="motivation"
                    value={opt.value}
                    checked={form.motivation === opt.value}
                    onChange={() => set('motivation', opt.value)}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
            {form.motivation === 'autre' && (
              <FormRow label="Préciser">
                <input
                  type="text"
                  value={form.motivation_autre}
                  onChange={e => set('motivation_autre', e.target.value)}
                  placeholder="Préciser le motif..."
                  style={inputStyle}
                />
              </FormRow>
            )}

            <div style={{ height: '0.5px', backgroundColor: '#f0ece9', margin: '4px 0 16px' }} />

            {/* 3. Analyse MOE */}
            <p style={{ fontSize: 12, fontWeight: 600, color: '#1F1B17', marginBottom: 12 }}>3. Analyse par le Maître d'Œuvre</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <label style={labelStyle}>Faisabilité technique</label>
                <YesNoToggle value={form.faisabilite_technique} onChange={v => set('faisabilite_technique', v)} />
              </div>
              <div>
                <label style={labelStyle}>Impact réglementaire</label>
                <YesNoToggle value={form.impact_reglementaire} onChange={v => set('impact_reglementaire', v)} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <label style={labelStyle}>Incidence sur le délai</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="number"
                    value={form.incidence_delai_valeur}
                    onChange={e => set('incidence_delai_valeur', e.target.value)}
                    placeholder="0"
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <select
                    value={form.incidence_delai_unite}
                    onChange={e => set('incidence_delai_unite', e.target.value)}
                    style={{ ...inputStyle, width: 'auto' }}
                  >
                    <option value="jours">jours</option>
                    <option value="semaines">semaines</option>
                  </select>
                </div>
              </div>
            </div>

            {detaille && (
              <div style={{ marginBottom: 12 }}>
                <label style={labelStyle}>Montant des travaux HT, détaillé</label>
                <DetailDevis postes={form.postes} onChange={changerPostes} categorieDevis={categorie}
                  totaux={saisieDetail.totaux} onAbandonner={() => changerPostes([])} />
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 4 }}>
              {!detaille && <div>
                <label style={labelStyle}>Montant des travaux HT (€)</label>
                {/* Le sens est choisi, pas tapé : il décide si le suivi
                    financier du lot monte ou descend */}
                <div role="radiogroup" aria-label="Sens du montant" style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  {[
                    { id: 'plus', libelle: '+ Plus-value', couleur: ROUGE_PLUS },
                    { id: 'moins', libelle: '− Moins-value', couleur: VERT_MOINS },
                  ].map(o => {
                    const actif = form.sens_montant === o.id
                    return (
                      <button key={o.id} type="button" role="radio" aria-checked={actif}
                        onClick={() => set('sens_montant', o.id)}
                        style={{
                          flex: 1, padding: '6px 8px', borderRadius: 2, fontSize: 11, cursor: 'pointer',
                          fontWeight: actif ? 600 : 400,
                          border: `1.5px solid ${actif ? o.couleur : '#d1d5db'}`,
                          background: actif ? o.couleur + '15' : 'white',
                          color: actif ? o.couleur : '#5E5854',
                        }}>
                        {o.libelle}
                      </button>
                    )
                  })}
                </div>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.montant_travaux_ht}
                  onChange={e => set('montant_travaux_ht', e.target.value.replace('-', ''))}
                  placeholder="0.00"
                  style={inputStyle}
                />
                {travHTNum !== 0 && (
                  <p style={{ fontSize: 10, fontWeight: 600, color: form.sens_montant === 'moins' ? VERT_MOINS : ROUGE_PLUS, marginTop: 3 }}>
                    {form.sens_montant === 'moins' ? '−' : '+'}{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Math.abs(travHTNum))} HT
                    {' '}≈ {form.sens_montant === 'moins' ? '−' : '+'}{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Math.abs(travHTNum) * tva)} TTC
                    {' '}au suivi financier du lot
                  </p>
                )}
                <button type="button" onClick={commencerDetail}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 8, padding: '5px 10px', minHeight: 0, borderRadius: 3, border: '0.5px solid #2A8A4E', background: 'transparent', color: '#2A8A4E', fontSize: 11.5, cursor: 'pointer' }}>
                  <ListPlus size={13} /> Détailler les plus et moins-values
                </button>
              </div>}
              <div>
                <label style={labelStyle}>Honoraires MOE supplémentaires HT (€)</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.montant_honoraires_ht}
                  onChange={e => set('montant_honoraires_ht', e.target.value)}
                  placeholder="0.00"
                  style={inputStyle}
                />
                {honHTNum !== 0 && (
                  <p style={{ fontSize: 10, color: '#9C9591', marginTop: 3 }}>
                    ≈ {new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(honHTNum * tva)} TTC
                  </p>
                )}
              </div>
            </div>

            <div style={{ height: '0.5px', backgroundColor: '#f0ece9', margin: '16px 0' }} />

            {/* 4. Décision MOA */}
            <p style={{ fontSize: 12, fontWeight: 600, color: '#1F1B17', marginBottom: 10 }}>4. Décision du Maître d'Ouvrage</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>Décision</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  {DECISION_OPTIONS.map(opt => {
                    const colors = {
                      en_attente: { border: '#d97706', bg: '#FEF3C7', color: '#92400E' },
                      accepte: { border: '#2A8A4E', bg: 'rgba(42,138,78,0.12)', color: '#3a6011' },
                      renonce: { border: '#9C9591', bg: '#F1EFE8', color: '#6b5f5a' },
                    }
                    const c = colors[opt.value]
                    const active = form.decision === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => set('decision', opt.value)}
                        style={{
                          flex: 1, padding: '5px 8px',
                          borderRadius: 3, border: '1px solid',
                          borderColor: active ? c.border : '#d1d5db',
                          backgroundColor: active ? c.bg : 'white',
                          color: active ? c.color : '#5E5854',
                          fontSize: 11, fontWeight: active ? 600 : 400,
                          cursor: 'pointer', transition: 'all 0.12s',
                        }}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <FormRow label="Date de décision">
                <input
                  type="date"
                  value={form.date_decision}
                  onChange={e => set('date_decision', e.target.value)}
                  style={inputStyle}
                />
              </FormRow>
            </div>
          </div>
        </fieldset>
        </div>

        {/* Footer */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap',
          padding: '14px 20px',
          borderTop: '0.5px solid rgba(0,0,0,0.1)',
          backgroundColor: '#FAF7F2',
          flexShrink: 0,
        }}>
          {erreur && (
            <p role="alert" style={{ flex: 1, minWidth: 200, margin: 0, fontSize: 12, color: '#B8412C' }}>
              Non enregistré : {erreur}
            </p>
          )}
          <button
            onClick={onClose}
            disabled={saving}
            style={{
              padding: '7px 16px', borderRadius: 2,
              border: '1px solid #d1d5db', backgroundColor: 'white',
              fontSize: 12, color: '#5E5854', cursor: 'pointer',
            }}
          >
            {lectureSeule ? 'Fermer' : 'Annuler'}
          </button>
          {!lectureSeule && <button
            onClick={() => handleSubmit(false)}
            disabled={saving}
            style={{
              padding: '7px 16px', borderRadius: 2,
              border: 'none', backgroundColor: '#2A8A4E',
              fontSize: 12, color: 'white', cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>}
          {!lectureSeule && <button
            onClick={() => handleSubmit(true)}
            disabled={saving}
            style={{
              padding: '7px 16px', borderRadius: 2,
              border: 'none', backgroundColor: '#E8602C',
              fontSize: 12, color: 'white', cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            Enregistrer et exporter PDF
          </button>}
        </div>
      </div>
    </div>
  )
}
