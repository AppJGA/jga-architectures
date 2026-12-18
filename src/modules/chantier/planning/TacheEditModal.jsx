import { useState, useEffect, useRef } from 'react'
import { segmentParDefautTache } from './segmentParDefaut'
import { Trash2, Save, X, Plus, Minimize2, Maximize2, ChevronRight } from 'lucide-react'
import { parseDate, formatDateISO, computeLag, dernierJourTache, dureeEntre } from './types'
import { creeraitUnCycle, entityKey } from './propagation'
import { DatePickerISO } from '../../../shared/components/DatePickerISO'

const LABEL = {
  display: 'block', fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
  letterSpacing: '0.06em', color: '#9C9591', marginBottom: 4,
}
const INPUT = {
  width: '100%', height: 36, padding: '0 10px', borderRadius: 2, fontSize: 13,
  border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: '#FAFAF9', outline: 'none',
  boxSizing: 'border-box', color: '#1F1B17',
}
const BTN = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  padding: '8px 14px', borderRadius: 2, fontSize: 12, cursor: 'pointer',
  border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151',
}
const BTN_PRIMARY = {
  ...BTN, backgroundColor: '#2A8A4E', color: 'white', border: 'none', fontWeight: 500,
}
const BTN_DANGER = {
  ...BTN, color: '#B8412C', borderColor: 'rgba(220,38,38,0.3)',
}

const MODAL_WIDTH = 460
const MODAL_MINIMIZED_HEIGHT = 44
// Hauteur de référence pour le centrage initial (la hauteur réelle est `auto`,
// plafonnée à 80vh — cette valeur approche la taille du formulaire déplié).
const MODAL_HEIGHT_REF = 600

// Position centrée dans la fenêtre (jamais négative sur un petit écran)
function centeredPosition() {
  return {
    x: Math.max(0, (window.innerWidth - MODAL_WIDTH) / 2),
    y: Math.max(0, (window.innerHeight - MODAL_HEIGHT_REF) / 2),
  }
}

// Maintient la modale dans les limites de la fenêtre pendant le drag
function clampPosition(x, y) {
  return {
    x: Math.max(0, Math.min(window.innerWidth - MODAL_WIDTH, x)),
    y: Math.max(0, Math.min(window.innerHeight - MODAL_MINIMIZED_HEIGHT, y)),
  }
}

// Même calcul que la barre du planning, fermetures bloquantes comprises : la
// date affichée ici est celle où la barre s'arrête.
function computeDateFin(debut, duree, periodes) {
  if (!debut) return ''
  return formatDateISO(dernierJourTache(debut, duree, periodes))
}

function computeDuree(debut, fin, periodes) {
  if (!debut || !fin) return 1
  return dureeEntre(debut, fin, periodes)
}

function emptyForm(lots, defaultDebut, lastUsedLotId) {
  const validLastUsed = lastUsedLotId && lots.some((l) => l.id === lastUsedLotId) ? lastUsedLotId : null
  return {
    num_tache: '',
    nom: '',
    debut: defaultDebut ?? formatDateISO(new Date()),
    duree: 5,
    avancement: 0,
    lot_id: validLastUsed ?? (lots.length > 0 ? lots[0].id : null),
    zone_id: null,
    depends_on: null,
    lag_days: null,
    lag_propose: undefined,
    appro_actif: false,
    appro_duree: 0,
    appro_materiau: null,
    delai_apres: 0,
    label_apres: null,
  }
}

// Champ enregistré en sortant du champ ou sur Entrée, pas à chaque frappe :
// chaque frappe lançait une écriture et le champ, piloté par la valeur en base,
// perdait des lettres en attendant la réponse.
function ChampDiffere({ valeur, onValider, ...props }) {
  const [brouillon, setBrouillon] = useState(valeur)
  const [actif, setActif] = useState(false)
  const [valeurVue, setValeurVue] = useState(valeur)
  if (!actif && valeur !== valeurVue) {
    setValeurVue(valeur)
    setBrouillon(valeur)
  }
  return (
    <input
      {...props}
      value={brouillon}
      onChange={(e) => setBrouillon(e.target.value)}
      onFocus={() => setActif(true)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
      onBlur={() => {
        setActif(false)
        if (brouillon !== valeur) onValider(brouillon)
      }}
    />
  )
}

// Prochain numéro disponible pour un lot donné (ex : "01" → "02")
function getNextNumero(lotId, tasks) {
  const tasksDuLot = tasks.filter((t) => t.lot_id === lotId)
  if (tasksDuLot.length === 0) return '01'
  const maxNum = Math.max(...tasksDuLot.map((t) => parseInt(t.num_tache, 10) || 0))
  return String(maxNum + 1).padStart(2, '0')
}

export function TacheEditModal({
  open, onClose, task, tasks, lots, onSave, onRequestDelete, mode, zones = [], colorMode = 'lot', defaultDebut = null,
  lastUsedLotId = null, createDefaults = null, dependances = [],
  getSegmentsForTache, addSegment, updateSegment, deleteSegment, periodes = [],
}) {
  const [form, setForm] = useState(emptyForm(lots))
  // Formulaire tel qu'à l'ouverture : à l'enregistrement, un champ que
  // l'utilisateur n'a pas touché reprend la valeur courante de la tâche, qui a
  // pu bouger entre-temps (glissement, propagation) — la modale n'est pas bloquante.
  const formInitial = useRef(null)
  const [saving, setSaving] = useState(false)
  const [erreur, setErreur] = useState(null)
  // Saisir la fin de la tâche par sa durée ou par sa date — les deux restent
  // synchronisées, seule la façon de l'exprimer change.
  const [inputMode, setInputMode] = useState('duree')
  // Sections repliables : dépliées d'office seulement si elles portent une valeur
  const [showDelais, setShowDelais] = useState(false)
  const [showSegments, setShowSegments] = useState(false)

  // ── Modale flottante : position, minimisation, drag ────────────────────────────
  const [position, setPosition] = useState(centeredPosition)
  const [minimized, setMinimized] = useState(false)
  const [isDraggingModal, setIsDraggingModal] = useState(false)
  const dragStartRef = useRef(null)
  const modalRef = useRef(null)

  // Recentrer à chaque ouverture — le composant reste monté entre deux ouvertures
  // (`open` pilote seulement le rendu), d'où la dépendance sur `open` plutôt que
  // sur le seul montage.
  useEffect(() => {
    if (!open) return
    setPosition(centeredPosition())
    setMinimized(false)
  }, [open])

  // Toujours repartir sur le formulaire visible quand on change de tâche
  useEffect(() => {
    if (open) setMinimized(false)
  }, [open, task?.id])

  // À l'ouverture, ne déplier que les sections qui contiennent quelque chose
  useEffect(() => {
    if (!open) return
    setShowDelais((task?.appro_duree ?? 0) > 0 || (task?.delai_apres ?? 0) > 0)
    setShowSegments((task?.id && getSegmentsForTache ? getSegmentsForTache(task.id) : []).length > 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id])

  // Une fenêtre rétrécie ne doit pas laisser la modale hors écran
  useEffect(() => {
    const handleResize = () => setPosition((prev) => clampPosition(prev.x, prev.y))
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // Initialisé à l'ouverture, au changement de tâche ou de mode — pas à chaque
  // changement de `tasks` : glisser une barre pendant la saisie effaçait le
  // formulaire, et l'enregistrer réécrivait l'ancien début.
  useEffect(() => {
    if (!open) return
    let initial
    if (task) {
      initial = { ...task, debut: String(task.debut).split('T')[0], lag_propose: undefined }
    } else {
      const base = emptyForm(lots, defaultDebut, lastUsedLotId)
      // Valeurs issues d'un dessin cliquer-glisser dans la timeline (debut/duree/
      // lot_id/zone_id) — remplacent les valeurs par défaut correspondantes.
      const merged = createDefaults ? { ...base, ...createDefaults } : base
      initial = {
        ...merged,
        // Une sous-tâche reçoit son numéro dans sa mère (createDefaults)
        num_tache: createDefaults?.num_tache ?? (merged.lot_id ? getNextNumero(merged.lot_id, tasks) : ''),
      }
    }
    formInitial.current = initial
    setForm(initial)
    setErreur(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id, mode, createDefaults])

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const segmentsDeTache = task?.id && getSegmentsForTache ? getSegmentsForTache(task.id) : []

  const handleAddSegment = async () => {
    if (!task?.id || !addSegment) return

    // Même règle que la roue d'une barre (`segmentParDefaut.js`), appliquée
    // aux valeurs en cours de saisie
    await addSegment(task.id, segmentParDefautTache(
      { debut: form.debut, duree: form.duree, zone_id: form.zone_id },
      segmentsDeTache, periodes,
    ))
  }

  // Nouveau lot : prochain numéro libre de ce lot (modifiable), en création
  // comme en modification — sinon deux « 03 » cohabitaient dans le lot d'arrivée
  const handleLotChange = (lotId) => {
    const lotInitial = formInitial.current?.lot_id
    setForm((f) => ({
      ...f,
      lot_id: lotId,
      num_tache: mode !== 'create' && lotId === lotInitial
        ? formInitial.current.num_tache
        : getNextNumero(lotId, tasks.filter((t) => t.id !== task?.id)),
    }))
  }

  const handleDependencyChange = (v) => {
    const newDependsOn = v === 'none' ? null : Number(v)
    if (newDependsOn == null) {
      setForm((f) => ({ ...f, depends_on: null, lag_days: null, lag_propose: undefined }))
      return
    }
    const parentTask = tasks.find((t) => t.id === newDependsOn)
    if (!parentTask || !form.debut) {
      setForm((f) => ({ ...f, depends_on: newDependsOn, lag_propose: undefined }))
      return
    }
    // L'écart proposé est mémorisé : s'il est retouché avant d'enregistrer,
    // c'est une saisie, et la tâche sera replacée d'après lui.
    const lag = computeLag(parentTask.debut, parentTask.duree, form.debut, periodes)
    setForm((f) => ({ ...f, depends_on: newDependsOn, lag_days: lag, lag_propose: lag }))
  }

  // Champs non modifiés dans la modale : valeur courante de la tâche
  const formAEnvoyer = () => {
    const initial = formInitial.current
    if (!task || !initial) return form
    const envoi = { ...form }
    Object.keys(form).forEach((c) => {
      if (c !== 'lag_propose' && form[c] === initial[c] && c in task) envoi[c] = task[c]
    })
    envoi.debut = String(envoi.debut).split('T')[0]
    if (form.lag_days === initial.lag_days && form.depends_on === initial.depends_on) envoi.lag_propose = undefined
    return envoi
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    // Le sélecteur de date est un champ readonly : il est exclu de la validation
    // HTML native (`required` y est sans effet), d'où ce contrôle explicite.
    if (!form.debut) return
    setSaving(true)
    setErreur(null)
    try {
      await onSave(formAEnvoyer())
      onClose()
    } catch (err) {
      // La modale reste ouverte avec la saisie : rien n'est perdu
      setErreur(err?.message ?? 'Enregistrement impossible')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!task?.id || !onRequestDelete) return
    onRequestDelete(task)
  }

  // ── Drag de la modale (header) ──────────────────────────────────────────────────
  const handleModalDragStart = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return
    setIsDraggingModal(true)
    dragStartRef.current = {
      mouseX: e.clientX, mouseY: e.clientY,
      modalX: position.x, modalY: position.y,
    }
  }

  useEffect(() => {
    if (!isDraggingModal) return

    const handleMove = (e) => {
      const dx = e.clientX - dragStartRef.current.mouseX
      const dy = e.clientY - dragStartRef.current.mouseY
      setPosition(clampPosition(
        dragStartRef.current.modalX + dx,
        dragStartRef.current.modalY + dy,
      ))
    }

    const handleUp = () => setIsDraggingModal(false)

    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
  }, [isDraggingModal])

  // Ni la tâche elle-même, ni ses descendantes : un lien vers l'une d'elles
  // fermerait une boucle.
  // Une tâche et ses sous-tâches ne se lient pas entre elles : la mère en est
  // l'enveloppe.
  const dependencyOptions = tasks.filter((t) => t.id !== task?.id
    && !(form.parent_id != null && t.id === form.parent_id)
    && !(task?.id != null && t.parent_id === task.id)
    && (!task?.id || !creeraitUnCycle(entityKey('task', t.id), entityKey('task', task.id), tasks, dependances)))

  // Sous-tâche : lot et zone sont ceux de sa mère. Mère : durée et avancement
  // se déduisent de ses sous-tâches (migration 093).
  const mereDeLaSousTache = form.parent_id != null ? tasks.find((t) => t.id === form.parent_id) ?? null : null
  const estMere = task?.id != null && tasks.some((t) => t.parent_id === task.id)

  if (!open) return null

  return (
    <div
      ref={modalRef}
      style={{
        position: 'fixed',
        left: position.x,
        top: position.y,
        width: MODAL_WIDTH,
        height: minimized ? MODAL_MINIMIZED_HEIGHT : 'auto',
        // Jamais plus haute que la fenêtre : le corps défile, le pied reste visible
        maxHeight: minimized ? MODAL_MINIMIZED_HEIGHT : 'calc(100vh - 48px)',
        overflow: 'hidden',
        background: 'white',
        border: '0.5px solid #E9E2D6',
        boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
        zIndex: 100,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Header — déplaçable */}
      <div
        onMouseDown={handleModalDragStart}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '10px 14px', background: '#F5F2F0',
          borderBottom: minimized ? 'none' : '0.5px solid #E9E2D6',
          cursor: isDraggingModal ? 'grabbing' : 'grab',
          userSelect: 'none', flexShrink: 0,
        }}
      >
        <span style={{
          fontSize: 12, fontWeight: 500, color: '#1F1B17',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {mode === 'create'
            ? (form.parent_id != null ? 'Nouvelle sous-tâche' : 'Nouvelle tâche')
            : task?.nom ?? 'Modifier la tâche'}
        </span>

        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setMinimized((v) => !v)}
            style={{
              width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9C9591',
            }}
            title={minimized ? 'Agrandir' : 'Réduire'}
          >
            {minimized ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={onClose}
            style={{
              width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9C9591',
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Contenu — masqué si minimisé */}
      {!minimized && (
        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
        >
          {/* Corps défilant */}
          <div style={{
            padding: '12px 16px', overflowY: 'auto', flex: 1, minHeight: 0,
            display: 'flex', flexDirection: 'column', gap: 10,
          }}>
          <p style={{ fontSize: 11, color: '#9C9591' }}>
            Les durées sont calculées en jours ouvrés (lun.–ven.).
          </p>
            {/* N° + Nom */}
            <div style={{ display: 'grid', gridTemplateColumns: '80px 1fr', gap: 10 }}>
              <div>
                <label style={LABEL}>N°</label>
                <input
                  value={form.num_tache ?? ''} onChange={(e) => set('num_tache', e.target.value)}
                  placeholder="01" required style={INPUT}
                  onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
                />
              </div>
              <div>
                <label style={LABEL}>Nom de la tâche</label>
                <input
                  value={form.nom ?? ''} onChange={(e) => set('nom', e.target.value)}
                  placeholder="Terrassement général" required style={INPUT}
                  onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
                />
              </div>
            </div>

            {/* Début + (Durée ou Date de fin) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={LABEL}>Date de début</label>
                <DatePickerISO
                  value={form.debut ?? ''}
                  onChange={(v) => set('debut', v)}
                  required
                  style={INPUT}
                />
              </div>
              <div>
                <label style={LABEL}>Fin de la tâche</label>

                {/* Choix du mode de saisie */}
                <div style={{
                  display: 'flex', border: '0.5px solid rgba(0,0,0,0.12)',
                  overflow: 'hidden', marginBottom: 4, width: 'fit-content',
                }}>
                  {[
                    { value: 'duree', label: 'Durée' },
                    { value: 'date_fin', label: 'Date fin' },
                  ].map((opt, idx) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setInputMode(opt.value)}
                      style={{
                        padding: '3px 10px', fontSize: 11, border: 'none',
                        borderRight: idx === 0 ? '0.5px solid rgba(0,0,0,0.12)' : 'none',
                        background: inputMode === opt.value ? '#1F1B17' : 'transparent',
                        color: inputMode === opt.value ? 'white' : '#5E5854',
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {estMere ? (
                  <p style={{ fontSize: 12, color: '#5E5854', padding: '6px 0' }}>
                    {form.duree ?? 1} jour(s) ouvré(s), d’après les sous-tâches
                  </p>
                ) : inputMode === 'duree' ? (
                  <input
                    type="number" min={1} value={form.duree ?? 1}
                    onChange={(e) => set('duree', Math.max(1, Number(e.target.value)))}
                    required style={INPUT}
                    onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                    onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
                  />
                ) : (
                  <DatePickerISO
                    value={computeDateFin(form.debut, form.duree, periodes)}
                    onChange={(v) => set('duree', computeDuree(form.debut, v, periodes))}
                    min={form.debut}
                    style={INPUT}
                  />
                )}

                {/* L'autre valeur, toujours visible en lecture seule */}
                <p style={{ fontSize: 10, color: '#9C9591', marginTop: 4 }}>
                  {inputMode === 'duree'
                    ? `Fin : ${form.debut
                        ? parseDate(computeDateFin(form.debut, form.duree, periodes)).toLocaleDateString('fr-FR')
                        : '—'}`
                    : `Durée : ${form.duree ?? 1} jour(s) ouvré(s)`}
                </p>
              </div>
            </div>

            {/* Lot + Avancement — appariés pour gagner une ligne */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {mereDeLaSousTache ? (
            <div>
              <label style={LABEL}>Tâche mère</label>
              <p style={{ fontSize: 12, color: '#1F1B17', padding: '6px 0', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {mereDeLaSousTache.num_tache} – {mereDeLaSousTache.nom}
              </p>
            </div>
            ) : (
            <div>
              <label style={LABEL}>Lot</label>
              <select
                value={form.lot_id != null ? String(form.lot_id) : 'none'}
                onChange={(e) => handleLotChange(e.target.value === 'none' ? null : e.target.value)}
                style={{ ...INPUT, cursor: 'pointer' }}
                onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
              >
                <option value="none">Sans lot</option>
                {lots.map((lot) => (
                  <option key={lot.id} value={String(lot.id)}>
                    {lot.num_lot} – {lot.nom}
                  </option>
                ))}
              </select>
            </div>
            )}

            {estMere ? (
            <div>
              <label style={LABEL}>Avancement : {form.avancement ?? 0}%</label>
              <p style={{ fontSize: 11, color: '#9C9591', padding: '6px 0' }}>Calculé d’après les sous-tâches</p>
            </div>
            ) : (
            <div>
              <label style={LABEL}>Avancement : {form.avancement ?? 0}%</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="range" min={0} max={100} step={5} value={form.avancement ?? 0}
                  onChange={(e) => set('avancement', Number(e.target.value))}
                  style={{ flex: 1, minWidth: 0, accentColor: '#2A8A4E' }}
                />
                <input
                  type="number" min={0} max={100} value={form.avancement ?? 0}
                  onChange={(e) => set('avancement', Math.max(0, Math.min(100, Number(e.target.value))))}
                  style={{ ...INPUT, width: 52, flexShrink: 0, padding: '0 4px', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}
                  onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
                />
              </div>
            </div>
            )}
            </div>

            {/* Zone */}
            {colorMode === 'zone' && zones.length > 0 && !mereDeLaSousTache && (
              <div>
                <label style={LABEL}>Zone</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  <button
                    type="button"
                    onClick={() => set('zone_id', null)}
                    style={{
                      padding: '4px 10px', fontSize: 12,
                      border: '0.5px solid rgba(0,0,0,0.15)',
                      borderRadius: 2,
                      background: !form.zone_id ? '#1F1B17' : 'transparent',
                      color: !form.zone_id ? 'white' : '#5E5854',
                      cursor: 'pointer',
                    }}
                  >
                    Aucune
                  </button>
                  {zones.map((zone) => (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => set('zone_id', zone.id)}
                      style={{
                        padding: '4px 10px', fontSize: 12,
                        border: `0.5px solid ${zone.couleur}`,
                        borderRadius: 2,
                        background: form.zone_id === zone.id ? zone.couleur : 'transparent',
                        color: form.zone_id === zone.id ? 'white' : zone.couleur,
                        cursor: 'pointer',
                        fontWeight: 500,
                      }}
                    >
                      {zone.nom}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Dépendance */}
            <div>
              <label style={LABEL}>Dépend de (chemin critique)</label>
              <select
                value={form.depends_on != null ? String(form.depends_on) : 'none'}
                onChange={(e) => handleDependencyChange(e.target.value)}
                style={{ ...INPUT, cursor: 'pointer' }}
                onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
              >
                <option value="none">Aucune dépendance</option>
                {dependencyOptions.map((t) => (
                  <option key={t.id} value={String(t.id)}>
                    {t.num_tache} – {t.nom}
                  </option>
                ))}
              </select>
            </div>

            {/* Lag */}
            {form.depends_on != null && (
              <div>
                <label style={LABEL}>Délai après fin de la tâche précédente (j. ouvrés)</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="number" value={form.lag_days ?? 0}
                    onChange={(e) => set('lag_days', Number(e.target.value))}
                    style={{ ...INPUT, width: 96, fontVariantNumeric: 'tabular-nums' }}
                    onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 3px rgba(232,96,44,0.12)' }}
                    onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.12)'; e.target.style.boxShadow = 'none' }}
                  />
                  <span style={{ fontSize: 11, color: '#9C9591' }}>
                    {(form.lag_days ?? 0) === 0 && 'Collée (commence le jour même de la fin)'}
                    {(form.lag_days ?? 0) === 1 && 'Collée (commence le lendemain ouvré)'}
                    {(form.lag_days ?? 0) > 1 && `${(form.lag_days ?? 0) - 1} jour(s) de battement`}
                    {(form.lag_days ?? 0) < 0 && `Chevauchement de ${Math.abs(form.lag_days ?? 0)} jour(s)`}
                  </span>
                </div>
              </div>
            )}

            {/* ── Délais avant / après ─────────────────────────────────────
                Purement visuels : ils n'entrent pas dans le calcul des chemins
                critiques, qui part toujours de la fin réelle de la tâche.
                Le délai AVANT réutilise les colonnes historiques d'appro
                (appro_duree / appro_materiau) — d'où l'absence de champ
                `delai_appro` en base. */}
            <div style={{ borderTop: '0.5px solid rgba(0,0,0,0.08)', paddingTop: 8 }}>
              <div
                onClick={() => setShowDelais((v) => !v)}
                style={{
                  cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
                  fontSize: 10, fontWeight: 500, color: '#9C9591',
                  textTransform: 'uppercase', letterSpacing: '0.08em',
                  padding: '4px 0', marginBottom: showDelais ? 8 : 0, userSelect: 'none',
                }}
              >
                <ChevronRight
                  size={12}
                  style={{ transform: showDelais ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}
                />
                Délais
                {!showDelais && ((form.appro_duree ?? 0) > 0 || (form.delai_apres ?? 0) > 0) && (
                  <span style={{ textTransform: 'none', letterSpacing: 0, color: '#5E5854' }}>
                    · {form.appro_duree || 0} j avant, {form.delai_apres || 0} j après
                  </span>
                )}
              </div>

              {showDelais && (<>
              {/* Délai avant */}
              <div style={{ border: '0.5px solid rgba(0,0,0,0.08)', padding: 12, marginBottom: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: '#5E5854', fontWeight: 500 }}>Délai avant</span>
                  <input
                    type="number" min={0}
                    value={form.appro_duree ?? 0}
                    onChange={(e) => set('appro_duree', Math.max(0, parseInt(e.target.value, 10) || 0))}
                    style={{
                      width: 60, padding: '3px 6px', fontSize: 12,
                      border: '0.5px solid rgba(0,0,0,0.12)',
                    }}
                  />
                  <span style={{ fontSize: 11, color: '#9C9591' }}>jours ouvrés</span>
                </div>
                <input
                  type="text"
                  value={form.appro_materiau ?? ''}
                  onChange={(e) => set('appro_materiau', e.target.value || null)}
                  placeholder="Motif (ex : livraison matériaux)"
                  style={{
                    width: '100%', padding: '5px 8px', fontSize: 11, boxSizing: 'border-box',
                    border: '0.5px solid rgba(0,0,0,0.12)', color: '#1F1B17',
                  }}
                />
              </div>

              {/* Délai après */}
              <div style={{ border: '0.5px solid rgba(0,0,0,0.08)', padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ fontSize: 11, color: '#5E5854', fontWeight: 500 }}>Délai après</span>
                  <input
                    type="number" min={0}
                    value={form.delai_apres ?? 0}
                    onChange={(e) => set('delai_apres', Math.max(0, parseInt(e.target.value, 10) || 0))}
                    style={{
                      width: 60, padding: '3px 6px', fontSize: 12,
                      border: '0.5px solid rgba(0,0,0,0.12)',
                    }}
                  />
                  <span style={{ fontSize: 11, color: '#9C9591' }}>jours ouvrés</span>
                </div>
                <input
                  type="text"
                  value={form.label_apres ?? ''}
                  onChange={(e) => set('label_apres', e.target.value || null)}
                  placeholder="Motif (ex : temps de séchage)"
                  style={{
                    width: '100%', padding: '5px 8px', fontSize: 11, boxSizing: 'border-box',
                    border: '0.5px solid rgba(0,0,0,0.12)', color: '#1F1B17',
                  }}
                />
              </div>
              </>)}
            </div>

            {/* Segments supplémentaires — pas pour une sous-tâche */}
            {mode === 'edit' && task?.id && task.parent_id == null && (
              <div style={{ borderTop: '0.5px solid rgba(0,0,0,0.08)', paddingTop: 8 }}>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  marginBottom: showSegments ? 8 : 0,
                }}>
                  <span
                    onClick={() => setShowSegments((v) => !v)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
                      fontSize: 10, fontWeight: 500, color: '#9C9591',
                      textTransform: 'uppercase', letterSpacing: '0.08em',
                      padding: '4px 0', userSelect: 'none',
                    }}
                  >
                    <ChevronRight
                      size={12}
                      style={{ transform: showSegments ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }}
                    />
                    Segments
                    {segmentsDeTache.length > 0 && ` (${segmentsDeTache.length})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => { setShowSegments(true); handleAddSegment() }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px',
                      fontSize: 11, borderRadius: 2,
                      border: '0.5px solid #E8602C',
                      background: 'transparent', color: '#E8602C', cursor: 'pointer',
                    }}
                  >
                    <Plus size={12} />
                    Ajouter un segment
                  </button>
                </div>

                {showSegments && segmentsDeTache.length === 0 && (
                  <p style={{ fontSize: 11, color: '#9C9591', fontStyle: 'italic', padding: '8px 0' }}>
                    Ajoutez des segments pour représenter cette tâche à d'autres périodes ou zones
                    (ex : dallage Zone 1 puis Zone 2).
                  </p>
                )}

                {showSegments && segmentsDeTache.map((seg, idx) => (
                  <div key={seg.id} style={{
                    display: 'grid', gridTemplateColumns: '1fr 1fr 80px 1fr auto 28px', gap: 8,
                    alignItems: 'center', padding: '8px 0',
                    borderBottom: '0.5px solid rgba(0,0,0,0.06)',
                  }}>
                    {/* Date début */}
                    <div>
                      {idx === 0 && (
                        <label style={{ fontSize: 10, color: '#9C9591', display: 'block', marginBottom: 3 }}>
                          DÉBUT
                        </label>
                      )}
                      <DatePickerISO
                        value={seg.date_debut}
                        onChange={(v) => updateSegment(seg.id, { date_debut: v })}
                        style={{
                          width: '100%', padding: '6px 8px', fontSize: 12,
                          border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2,
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    {/* Nom (optionnel — sinon nom de la tâche parente) */}
                    <div>
                      {idx === 0 && (
                        <label style={{ fontSize: 10, color: '#9C9591', display: 'block', marginBottom: 3 }}>
                          NOM (optionnel)
                        </label>
                      )}
                      <ChampDiffere
                        valeur={seg.nom ?? ''}
                        onValider={(v) => updateSegment(seg.id, { nom: v || null })}
                        placeholder={task.nom}
                        style={{
                          width: '100%', padding: '6px 8px', fontSize: 12,
                          border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, color: '#1F1B17',
                        }}
                      />
                    </div>

                    {/* Durée */}
                    <div>
                      {idx === 0 && (
                        <label style={{ fontSize: 10, color: '#9C9591', display: 'block', marginBottom: 3 }}>
                          DURÉE (j)
                        </label>
                      )}
                      <ChampDiffere
                        type="number"
                        min={1}
                        valeur={String(seg.duree_jours ?? 1)}
                        onValider={(v) => updateSegment(seg.id, { duree_jours: Math.max(1, parseInt(v, 10) || 1) })}
                        style={{
                          width: '100%', padding: '6px 8px', fontSize: 12,
                          border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2,
                        }}
                      />
                    </div>

                    {/* Zone */}
                    <div>
                      {idx === 0 && (
                        <label style={{ fontSize: 10, color: '#9C9591', display: 'block', marginBottom: 3 }}>
                          ZONE
                        </label>
                      )}
                      <select
                        value={seg.zone_id ?? ''}
                        onChange={(e) => updateSegment(seg.id, { zone_id: e.target.value || null })}
                        style={{
                          width: '100%', padding: '6px 8px', fontSize: 12,
                          border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2,
                        }}
                      >
                        <option value="">— Même zone</option>
                        {zones.map((z) => (
                          <option key={z.id} value={z.id}>{z.nom}</option>
                        ))}
                      </select>
                    </div>

                    {/* Afficher le nom */}
                    <label style={{
                      display: 'flex', alignItems: 'center',
                      gap: 6, fontSize: 11, color: '#5E5854',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      marginTop: idx === 0 ? 16 : 0,
                    }}>
                      <input
                        type="checkbox"
                        checked={seg.afficher_nom ?? false}
                        onChange={(e) => updateSegment(seg.id, { afficher_nom: e.target.checked })}
                        style={{ cursor: 'pointer' }}
                      />
                      Nom
                    </label>

                    {/* Supprimer */}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Supprimer ce segment et ses liens ?')) deleteSegment(seg.id)
                      }}
                      style={{
                        width: 28, height: 28,
                        border: '0.5px solid rgba(220,38,38,0.3)',
                        background: '#FEF2F2', color: '#DC2626', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        marginTop: idx === 0 ? 16 : 0,
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}

          </div>

          {/* Pied fixe — toujours visible, quelle que soit la hauteur du formulaire */}
          {erreur && (
            <p style={{ flexShrink: 0, fontSize: 12, color: '#B8412C', padding: '8px 16px 0', margin: 0 }}>
              {erreur}
            </p>
          )}
          <div style={{
            flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
            gap: 8, padding: '10px 16px', background: 'white',
            borderTop: '0.5px solid #E9E2D6',
          }}>
              {mode === 'edit' && onRequestDelete && (
                <button type="button" style={{ ...BTN_DANGER, marginRight: 'auto' }}
                  onClick={handleDelete}>
                  <Trash2 size={13} />
                  Supprimer
                </button>
              )}
              <button type="button" style={BTN} onClick={onClose} disabled={saving}>
                <X size={13} /> Annuler
              </button>
              <button type="submit" style={{ ...BTN_PRIMARY, opacity: saving ? 0.7 : 1 }} disabled={saving}>
                <Save size={13} />
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
