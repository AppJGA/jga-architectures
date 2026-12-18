import { useState } from 'react'
import { Pencil, GripVertical, ListTree } from 'lucide-react'
import { hauteurTeteLot } from './GanttTimeline'

// « Détailler » une zone ou un lot : ouvre la vue Détail (sous-tâches). Reste
// actif en lecture seule : c'est une façon de regarder, pas de modifier.
function BoutonDetailler({ onClick, nom }) {
  return (
    <button
      type="button"
      data-consultation="libre"
      data-compact
      title={`Détailler ${nom} : découper ses tâches en sous-tâches`}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      style={{
        marginLeft: 'auto', flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 3,
        height: 20, padding: '0 6px', fontSize: 10, fontWeight: 500, lineHeight: 1, cursor: 'pointer',
        color: 'var(--affaire-accent, #E8602C)', background: 'rgba(255,255,255,0.7)',
        border: '0.5px solid var(--affaire-accent, #E8602C)', borderRadius: 2,
        minHeight: 0, minWidth: 0,
      }}
    >
      <ListTree size={11} strokeWidth={1.75} />
      Détailler
    </button>
  )
}

// Avancement d'une tâche détaillée : calculé d'après ses sous-tâches, pas saisi
function AvancementCalcule({ valeur, compact }) {
  return (
    <span
      title="Calculé d'après les sous-tâches"
      style={{
        width: 46, textAlign: 'center', fontSize: compact ? 10 : 11, color: '#5E5854',
        fontVariantNumeric: 'tabular-nums', fontStyle: 'italic',
      }}
    >
      {valeur ?? 0} %
    </span>
  )
}

function getBarColor(task, lotColor, zones, colorMode) {
  if (colorMode === 'zone') {
    if (task.zone_id) {
      const zone = zones.find((z) => z.id === task.zone_id)
      return zone?.couleur ?? '#C9C4C0'
    }
    return '#C9C4C0'
  }
  return lotColor
}

// Métriques dérivées de la hauteur de ligne. Partagées par les deux groupements
// (par lot et par zone), qui sont rendus par deux composants distincts : les
// garder ici évite qu'une des deux branches soit oubliée.
function rowMetrics(rowHeight) {
  const compact = rowHeight <= 28
  return {
    compact,
    nomFontSize: compact ? 11 : rowHeight >= 44 ? 13 : 12,
    inputHeight: compact ? 18 : 24,
    puceHeight: compact ? 12 : 16,
    numFontSize: compact ? 10 : 11,
  }
}

// Avancement saisi au clavier : brouillon local, enregistré en sortant du champ
// ou sur Entrée. À chaque frappe, « 100 » créait trois étapes d'historique et
// trois écritures concurrentes dont la plus lente pouvait l'emporter.
function ChampAvancement({ valeur, onValider, style, onFocus, onBlur }) {
  const [brouillon, setBrouillon] = useState(String(valeur ?? 0))
  const [actif, setActif] = useState(false)
  // Valeur venue d'ailleurs (annulation, rechargement) : reprise hors saisie
  const [valeurVue, setValeurVue] = useState(valeur)
  if (!actif && valeur !== valeurVue) {
    setValeurVue(valeur)
    setBrouillon(String(valeur ?? 0))
  }

  const valider = () => {
    const v = Math.max(0, Math.min(100, Math.round(Number(brouillon) || 0)))
    setBrouillon(String(v))
    setValeurVue(v)
    if (v !== valeur) onValider(v)
  }

  return (
    <input
      type="number" min={0} max={100} value={brouillon}
      onChange={(e) => setBrouillon(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onFocus={(e) => { setActif(true); onFocus?.(e) }}
      onBlur={(e) => { setActif(false); valider(); onBlur?.(e) }}
      // Sur tablette, la règle générale des champs (48 px au moins, index.css)
      // rendait la case plus haute que la ligne de la tâche
      style={{ minHeight: 0, ...style }}
    />
  )
}

export function GanttSidebar({
  tasks, lots, rows = null, rowHeight, headerHeight, onEdit, onAvancementChange, zones = [], colorMode = 'lot',
  onReorderTask, dragOverTaskId = null, onDragOverTaskChange, tacheSelectionneeId = null,
  resume = null, meres = null, onDetailler = null, enDetail = false,
}) {
  const [draggedTaskId, setDraggedTaskId] = useState(null)

  if (resume) {
    return <ResumeSidebar lignes={resume} rowHeight={rowHeight} headerHeight={headerHeight} />
  }

  if (rows) {
    return (
      <ZoneGroupedSidebar
        rows={rows} lots={lots} rowHeight={rowHeight} headerHeight={headerHeight}
        onEdit={onEdit} onAvancementChange={onAvancementChange} tacheSelectionneeId={tacheSelectionneeId}
        meres={meres} onDetailler={enDetail ? null : onDetailler}
      />
    )
  }

  const lotsWithTasks = lots
    .map((lot) => ({ lot, tasks: tasks.filter((t) => t.lot_id === lot.id) }))
    .filter(({ tasks }) => tasks.length > 0)

  const unassigned = tasks.filter((t) => t.lot_id == null)

  const handleTaskDragStart = (e, taskId) => {
    setDraggedTaskId(taskId)
    e.dataTransfer.effectAllowed = 'move'
    e.currentTarget.style.opacity = '0.4'
  }

  const handleTaskDragEnd = (e) => {
    e.currentTarget.style.opacity = '1'
    setDraggedTaskId(null)
    onDragOverTaskChange?.(null)
  }

  const handleTaskDragOver = (e, taskId) => {
    e.preventDefault()
    if (taskId !== draggedTaskId) onDragOverTaskChange?.(taskId)
  }

  const handleTaskDrop = (e, targetTaskId) => {
    e.preventDefault()
    if (draggedTaskId && draggedTaskId !== targetTaskId) {
      onReorderTask?.(draggedTaskId, targetTaskId)
    }
    setDraggedTaskId(null)
    onDragOverTaskChange?.(null)
  }

  const dragHandlers = { draggedTaskId, dragOverTaskId, handleTaskDragStart, handleTaskDragEnd, handleTaskDragOver, handleTaskDrop }

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10, flexShrink: 0,
        display: 'flex', alignItems: 'center',
        padding: '0 12px', height: headerHeight,
        backgroundColor: 'rgba(245,242,240,0.8)',
        borderBottom: '0.5px solid rgba(0,0,0,0.08)',
        fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
        letterSpacing: '0.08em', color: '#9C9591',
      }}>
        <span style={{ width: 20, flexShrink: 0 }} />
        <span style={{ width: 48, flexShrink: 0 }}>N°</span>
        <span style={{ flex: 1, minWidth: 0 }}>Tâche</span>
        <span style={{ width: 56, flexShrink: 0, textAlign: 'center' }}>Av. %</span>
        <span style={{ width: 24, flexShrink: 0 }} />
      </div>

      {/* Lots + tasks */}
      {lotsWithTasks.map(({ lot, tasks: lotTasks }) => (
        <div key={lot.id}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '0 12px 0 9px', height: hauteurTeteLot(rowHeight), boxSizing: 'border-box',
            backgroundColor: `${lot.couleur}18`,
            borderBottom: `2px solid ${lot.couleur}`,
            borderLeft: `3px solid ${lot.couleur}`,
          }}>
            <div style={{
              width: 10, height: 10, borderRadius: 2, flexShrink: 0,
              backgroundColor: lot.couleur,
            }} />
            <span style={{
              fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
              letterSpacing: '0.05em', color: lot.couleur,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {lot.num_lot} – {lot.nom}
            </span>
            {onDetailler && <BoutonDetailler nom={`le lot ${lot.num_lot}`} onClick={() => onDetailler({ type: 'lot', id: lot.id })} />}
          </div>
          {lotTasks.map((task) => (
            <TaskRow key={task.id} task={task} mere={meres?.has(task.id) ?? false} lotColor={getBarColor(task, lot.couleur, zones, colorMode)} rowHeight={rowHeight}
              onEdit={onEdit} onAvancementChange={onAvancementChange} {...dragHandlers}
              selectionnee={task.id === tacheSelectionneeId} />
          ))}
        </div>
      ))}

      {/* Unassigned tasks */}
      {unassigned.length > 0 && (
        <div>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '0 12px 0 9px', height: hauteurTeteLot(rowHeight), boxSizing: 'border-box',
            backgroundColor: 'rgba(155,143,133,0.08)',
            borderBottom: '2px solid #C9C4C0',
            borderLeft: '3px solid #C9C4C0',
          }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#9C9591' }}>
              Sans lot
            </span>
            {onDetailler && <BoutonDetailler nom="les tâches sans lot" onClick={() => onDetailler({ type: 'lot', id: null })} />}
          </div>
          {unassigned.map((task) => (
            <TaskRow key={task.id} task={task} mere={meres?.has(task.id) ?? false} lotColor={getBarColor(task, '#94a3b8', zones, colorMode)} rowHeight={rowHeight}
              onEdit={onEdit} onAvancementChange={onAvancementChange} {...dragHandlers}
              selectionnee={task.id === tacheSelectionneeId} />
          ))}
        </div>
      )}
    </div>
  )
}

// Tâche touchée sur la timeline (menu radial ouvert ou en édition) : sa ligne
// est repérée ici aussi, la barre pouvant être loin du nom à l'écran.
const FOND_SELECTION = 'rgba(232,96,44,0.06)'

function TaskRow({
  task, lotColor, rowHeight, onEdit, onAvancementChange, selectionnee = false, mere = false,
  draggedTaskId, dragOverTaskId, handleTaskDragStart, handleTaskDragEnd, handleTaskDragOver, handleTaskDrop,
}) {
  const isDragOver = dragOverTaskId === task.id && draggedTaskId !== task.id

  // La ligne compacte (24 px) ne peut pas loger un champ de 24 px plus ses
  // bordures : on resserre le champ et la typographie en conséquence.
  const { compact, nomFontSize, inputHeight, puceHeight, numFontSize } = rowMetrics(rowHeight)

  return (
    <div
      className="group"
      draggable
      onDragStart={(e) => handleTaskDragStart(e, task.id)}
      onDragEnd={handleTaskDragEnd}
      onDragOver={(e) => handleTaskDragOver(e, task.id)}
      onDrop={(e) => handleTaskDrop(e, task.id)}
      style={{
        display: 'flex', alignItems: 'center', height: rowHeight,
        padding: '0 12px', borderBottom: '0.5px solid rgba(0,0,0,0.06)',
        borderTop: isDragOver ? '2px solid #E8602C' : '2px solid transparent',
        transition: 'background-color 0.1s, border-top 0.1s',
        backgroundColor: selectionnee ? FOND_SELECTION : undefined,
      }}
      onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(155,143,133,0.06)'}
      onMouseLeave={e => e.currentTarget.style.backgroundColor = selectionnee ? FOND_SELECTION : ''}
    >
      {/* Poignée de drag */}
      <div
        className="opacity-0 group-hover:opacity-100"
        style={{
          cursor: 'grab', padding: '0 4px', display: 'flex', alignItems: 'center',
          color: '#9C9591', flexShrink: 0, transition: 'opacity 0.15s',
        }}
      >
        <GripVertical size={12} strokeWidth={1.25} />
      </div>

      {/* Color bar + task number */}
      <div style={{ display: 'flex', width: 48, flexShrink: 0, alignItems: 'center', gap: 6 }}>
        <div style={{ width: 2, height: puceHeight, borderRadius: 2, backgroundColor: lotColor }} />
        <span style={{ fontSize: numFontSize, fontWeight: 600, color: '#9C9591', fontVariantNumeric: 'tabular-nums' }}>
          {task.num_tache}
        </span>
      </div>

      {/* Task name */}
      <button
        style={{
          flex: 1, minWidth: 0, textAlign: 'left', fontSize: nomFontSize,
          color: selectionnee ? '#E8602C' : '#1F1B17',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          background: 'none', border: 'none', cursor: 'pointer', padding: 0,
        }}
        onClick={() => onEdit(task)}
        onMouseEnter={e => e.currentTarget.style.color = '#E8602C'}
        onMouseLeave={e => e.currentTarget.style.color = selectionnee ? '#E8602C' : '#1F1B17'}
      >
        {task.nom}
        {task.appro_actif && task.appro_duree > 0 && (
          <span style={{
            fontSize: 9, color: '#9C9591', background: '#FAF7F2',
            borderRadius: 3, padding: '1px 4px', marginLeft: 4, flexShrink: 0,
            fontVariantNumeric: 'tabular-nums',
          }}>
            +{task.appro_duree}j
          </span>
        )}
      </button>

      {/* Avancement input */}
      <div style={{ width: 56, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {mere ? <AvancementCalcule valeur={task.avancement} compact={compact} /> : <ChampAvancement
          valeur={task.avancement}
          onValider={(v) => onAvancementChange(task.id, v)}
          style={{
            width: 46, height: inputHeight, borderRadius: 3, textAlign: 'center', fontSize: compact ? 10 : 11,
            border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: '#FAFAF9',
            padding: '0 4px', fontVariantNumeric: 'tabular-nums', outline: 'none',
          }}
          onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 2px rgba(224,90,30,0.1)' }}
          onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.15)'; e.target.style.boxShadow = 'none' }}
        />}
      </div>

      {/* Edit button */}
      <button
        onClick={() => onEdit(task)}
        className="opacity-0 group-hover:opacity-100"
        style={{
          width: 24, height: 24, flexShrink: 0, display: 'flex', alignItems: 'center',
          justifyContent: 'center', borderRadius: 3, background: 'none', border: 'none',
          cursor: 'pointer', color: '#9C9591', transition: 'opacity 0.15s',
        }}
        onMouseEnter={e => e.currentTarget.style.color = '#E8602C'}
        onMouseLeave={e => e.currentTarget.style.color = '#9C9591'}
      >
        <Pencil size={12} />
      </button>
    </div>
  )
}

// ─── Groupement "Par zone" ──────────────────────────────────────────────────────
//
// Contrairement au groupement par lot (calculé ci-dessus depuis tasks+lots), les
// lignes sont ici précalculées par le parent (une tâche peut apparaître plusieurs
// fois — une fois par zone où elle a un segment). Pas de drag & drop de
// réorganisation ici : l'ordre des lignes dans une zone reflète l'ordre par lot,
// et une tâche peut apparaître sur plusieurs lignes, ce que la réorganisation
// (au sein d'un seul lot) ne gère pas.
function ZoneGroupedSidebar({
  rows, lots, rowHeight, headerHeight, onEdit, onAvancementChange, tacheSelectionneeId, meres = null, onDetailler = null,
}) {
  const { compact, nomFontSize, inputHeight, puceHeight, numFontSize } = rowMetrics(rowHeight)

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10, flexShrink: 0,
        display: 'flex', alignItems: 'center',
        padding: '0 12px', height: headerHeight,
        backgroundColor: 'rgba(245,242,240,0.8)',
        borderBottom: '0.5px solid rgba(0,0,0,0.08)',
        fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
        letterSpacing: '0.08em', color: '#9C9591',
      }}>
        <span style={{ width: 48, flexShrink: 0 }}>N°</span>
        <span style={{ flex: 1, minWidth: 0 }}>Tâche</span>
        <span style={{ width: 56, flexShrink: 0, textAlign: 'center' }}>Av. %</span>
        <span style={{ width: 24, flexShrink: 0 }} />
      </div>

      {rows.map((row) => {
        if (row.type === 'header-zone') {
          return (
            <div key={row.id} style={{
              height: headerHeight,
              display: 'flex', alignItems: 'center',
              padding: '0 12px',
              background: row.couleur ? `${row.couleur}18` : '#F5F2F0',
              borderBottom: `2px solid ${row.couleur ?? '#C9C4C0'}`,
              borderLeft: `3px solid ${row.couleur ?? '#C9C4C0'}`,
            }}>
              <span style={{
                fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: '0.06em', color: row.couleur ?? '#5E5854',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {row.displayName}
              </span>
              {onDetailler && row.zoneId != null && (
                <BoutonDetailler nom={`la zone ${row.displayName}`} onClick={() => onDetailler({ type: 'zone', id: row.zoneId })} />
              )}
            </div>
          )
        }

        const lot = lots.find((l) => l.id === row.lotId)
        const isDuplicate = row.showMainBar === false
        const selectionnee = !isDuplicate && row.task.id === tacheSelectionneeId
        const sousTache = (row.niveau ?? 0) > 0
        const mere = meres?.has(row.task.id) ?? false

        return (
          <div
            key={row.id}
            className="group"
            style={{
              display: 'flex', alignItems: 'center', height: rowHeight,
              padding: '0 12px', borderBottom: '0.5px solid rgba(0,0,0,0.06)', gap: 6,
              backgroundColor: selectionnee ? FOND_SELECTION : undefined,
            }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(155,143,133,0.06)'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = selectionnee ? FOND_SELECTION : ''}
          >
            {/* Color bar + numéro */}
            <div style={{ display: 'flex', width: 48, flexShrink: 0, alignItems: 'center', gap: 6 }}>
              <div style={{ width: 2, height: puceHeight, borderRadius: 2, backgroundColor: lot?.couleur ?? '#C9C4C0' }} />
              <span style={{ fontSize: numFontSize, fontWeight: 600, color: '#9C9591', fontVariantNumeric: 'tabular-nums' }}>
                {row.numero}
              </span>
            </div>

            {/* Nom — italique sur une ligne dupliquée (segments seulement) */}
            <button
              style={{
                flex: 1, minWidth: 0, textAlign: 'left', fontSize: sousTache ? nomFontSize - 1 : nomFontSize,
                color: sousTache ? '#5E5854' : '#1F1B17', fontWeight: mere ? 600 : 400,
                paddingLeft: sousTache ? 14 : 0,
                fontStyle: isDuplicate ? 'italic' : 'normal',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                background: 'none', border: 'none', cursor: 'pointer', padding: 0,
              }}
              onClick={() => onEdit(row.task)}
              onMouseEnter={e => e.currentTarget.style.color = '#E8602C'}
              onMouseLeave={e => e.currentTarget.style.color = sousTache ? '#5E5854' : '#1F1B17'}
            >
              {sousTache && <span style={{ color: '#C9C4C0', marginRight: 4 }}>└</span>}
              {row.displayName}
            </button>

            {/* Avancement — seulement sur la ligne principale de la tâche */}
            <div style={{ width: 56, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {!isDuplicate && mere && <AvancementCalcule valeur={row.task.avancement} compact={compact} />}
              {!isDuplicate && !mere && (
                <ChampAvancement
                  valeur={row.task.avancement}
                  onValider={(v) => onAvancementChange(row.task.id, v)}
                  style={{
                    width: 46, height: inputHeight, borderRadius: 3, textAlign: 'center', fontSize: compact ? 10 : 11,
                    border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: '#FAFAF9',
                    padding: '0 4px', fontVariantNumeric: 'tabular-nums', outline: 'none',
                  }}
                  onFocus={e => { e.target.style.borderColor = '#E8602C'; e.target.style.boxShadow = '0 0 0 2px rgba(224,90,30,0.1)' }}
                  onBlur={e => { e.target.style.borderColor = 'rgba(0,0,0,0.15)'; e.target.style.boxShadow = 'none' }}
                />
              )}
            </div>

            {/* Lot — fine bande de couleur (le nom complet reste en tooltip) :
                la colonne est trop étroite pour un libellé lisible. */}
            <div
              title={lot?.nom ?? ''}
              style={{
                width: 4,
                height: 20,
                background: lot?.couleur ?? '#C9C4C0',
                flexShrink: 0,
                borderRadius: 1,
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

// ─── Mode Résumé ──────────────────────────────────────────────────────────────
// Une ligne par lot (ou par zone) : nom et avancement global, pondéré par la
// durée des tâches (`resumePlanning`). Consultation seule, rien à saisir.
function ResumeSidebar({ lignes, rowHeight, headerHeight }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{
        position: 'sticky', top: 0, zIndex: 10, flexShrink: 0,
        display: 'flex', alignItems: 'center',
        padding: '0 12px', height: headerHeight,
        backgroundColor: 'rgba(245,242,240,0.8)',
        borderBottom: '0.5px solid rgba(0,0,0,0.08)',
        fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
        letterSpacing: '0.08em', color: '#9C9591',
      }}>
        <span style={{ flex: 1, minWidth: 0 }}>Résumé</span>
        <span style={{ width: 56, flexShrink: 0, textAlign: 'center' }}>Av. %</span>
      </div>
      {lignes.map((ligne) => (
        <div key={ligne.id} title={`${ligne.nbTaches} tâche${ligne.nbTaches > 1 ? 's' : ''}`} style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '0 12px', height: rowHeight, boxSizing: 'border-box',
          backgroundColor: `${ligne.couleur}12`,
          borderBottom: '0.5px solid rgba(0,0,0,0.05)',
        }}>
          <div style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, backgroundColor: ligne.couleur }} />
          <span style={{
            flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: '#1F1B17',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {ligne.numero ? `${ligne.numero} – ` : ''}{ligne.nom}
          </span>
          <span style={{ width: 56, flexShrink: 0, textAlign: 'center', fontSize: 11, color: '#5E5854', fontVariantNumeric: 'tabular-nums' }}>
            {ligne.avancement} %
          </span>
        </div>
      ))}
    </div>
  )
}
