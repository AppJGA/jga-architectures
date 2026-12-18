import { DecalagePlanningModal } from './DecalagePlanningModal'
import { ImportPlanningModal } from '../../../shared/planning/ImportPlanningModal'
import { listerAffairesSources } from '../../../shared/planning/sourcesImport'
import { useEcheancesNotion } from '../../../shared/notion/useEcheancesNotion'
import { preparerImport } from './importPlanning'
import { chargerPlanningSource, ecrireImport } from './importEcriture'
import { usePincementZoom } from '../../../shared/planning/usePincementZoom'
import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useOuvertureRecherche } from '../../../shared/recherche/useOuvertureRecherche'
import { segmentParDefautTache } from './segmentParDefaut'
import { Trash2, X, ZoomIn, ZoomOut, Calendar, Eye, Layers, Palette, ArrowLeft, ListTree } from 'lucide-react'
import { parseDate, formatDateISO, addWorkingDays, addWorkingDaysBlocked, dernierJourTache } from './types'
import {
  propagateAllDependencies, endDateChanged, entityKey, reconcilierLienHistorique, lagsDependancesCible,
  propagerDepuisRacines, skipBlockedPeriods, recalerEnveloppes,
} from './propagation'
import {
  tachesGenerales, enfantsParMere, avecMeresCalculees, sousTacheParDefaut, lireDetail, ecrireDetail,
  lignesDetail, lienInterdit, estSousTache,
} from './sousTaches'
import { buildRowsByZone } from './groupByZone'
import { resumePlanning } from './resumeLogique'
import { COULEUR_LIGNE_AVANCEMENT } from './ligneAvancement'
import { exporterPlanningChantierExcel } from './exportPlanningChantierExcel'
import { trierZones } from '../../../shared/hooks/ordreZones'
import { useUndoRedo } from '../../../shared/hooks/useUndoRedo'
import { diffSnapshots, diffEstVide } from './snapshotDiff'
import { jalonsARecaler, dateAncre, champsAccroche, CHAMPS_DETACHE } from './jalonsAncres'
import { ancrageDisponible } from '../../../shared/planning/ancrage'
import { supabase } from '../../../core/supabase/client'
import { usePlanningZones } from '../../../shared/hooks/usePlanningZones'
import { usePlanningSegments } from '../../../shared/hooks/usePlanningSegments'
import { usePlanningDependances } from '../../../shared/hooks/usePlanningDependances'
import { usePeriodesBloquees } from '../../../shared/hooks/usePeriodesBloquees'
import { GanttToolbar } from './GanttToolbar'
import { GanttSidebar } from './GanttSidebar'
import { ZoneConsultation } from '../../../shared/components/ZoneConsultation'
import { GanttTimeline, HEADER_HEIGHT } from './GanttTimeline'
import { TacheEditModal } from './TacheEditModal'
import { LotsColorModal } from './LotsColorModal'
import { ExportPdfModal } from './ExportPdfModal'
import { JalonModal } from './JalonModal'
import { ZonesModal } from './ZonesModal'
import { PeriodesBloqueesModal } from './PeriodesBloqueesModal'
import { numeroLot } from '../../../shared/lots/numeroLot'

// ─── Prochaine date disponible (pour la création d'une nouvelle tâche) ────────
//
// Lendemain ouvré de la fin de la tâche qui se termine le plus tard.
//
function getNextAvailableDate(tasks) {
  if (!tasks || tasks.length === 0) return new Date()

  let maxEnd = null
  tasks.forEach((task) => {
    if (!task.debut) return
    const fin = addWorkingDays(parseDate(task.debut), (task.duree ?? 1) - 1)
    if (!maxEnd || fin > maxEnd) maxEnd = fin
  })

  if (!maxEnd) return new Date()
  return addWorkingDays(maxEnd, 1)
}

// La tâche elle-même peut revenir de la propagation, corrigée par l'enveloppe
// de ses sous-tâches : la correction rejoint sa propre écriture, pour ne
// jamais écrire deux fois la même ligne en parallèle.
function retirerPropre(cascades, id) {
  const cle = entityKey('task', id)
  const u = cascades.get(cle)
  if (!u) return null
  cascades.delete(cle)
  return { debut: u.debut, duree: u.duree }
}

const LIEN_INTERDIT = 'Une tâche et ses sous-tâches ne se lient pas : la tâche suit déjà ses sous-tâches'

// Tâches telles qu'après une cascade
function appliquerCascade(taches, cascades) {
  return taches.map((t) => {
    const u = cascades.get(entityKey('task', t.id))
    return u ? { ...t, debut: u.debut, ...(u.enveloppe ? { duree: u.duree } : {}) } : t
  })
}

// Densité déduite de la hauteur de ligne active dans l'éditeur
function densityFromRowHeight(rowHeight) {
  if (rowHeight <= 28) return 'compact'
  if (rowHeight >= 44) return 'confort'
  return 'normal'
}

// Densité des lignes du Gantt
const ROW_HEIGHT_OPTIONS = [
  { label: 'Compact', value: 24 },
  { label: 'Normal', value: 36 },
  { label: 'Confort', value: 48 },
]
const ROW_HEIGHT_DEFAUT = 36

const DEFAULT_DAY_WIDTH = 40

// ── Bornes de zoom ──────────────────────────────────────────────────────────────
// Vue jour : `dayWidth` est un pixel/jour brut. Vues semaine/mois : `zoomLevel`
// est un facteur multiplicatif appliqué à WEEK_WIDTH_BASE/MONTH_WIDTH_BASE.
const DAY_WIDTH_MIN = 4
const DAY_WIDTH_MAX = 100
const ZOOM_LEVEL_MIN = 0.1
const ZOOM_LEVEL_MAX = 4

export function GanttChart({ affaireId, affaireNumero = '', affaireTitre = '', affaire = {}, onModifierAffaire, lectureSeule = false }) {
  const [tasks, setTasks] = useState([])
  const [lots, setLots] = useState([])
  const [dayWidth, setDayWidth] = useState(DEFAULT_DAY_WIDTH)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(null)

  const [jalons, setJalons] = useState([])
  // Glissement de segment en cours : le recalage des jalons attend sa fin
  const [gesteSegment, setGesteSegment] = useState(false)

  const [undoError, setUndoError] = useState(null)
  const [editingTask, setEditingTask] = useState(null)
  const [showTaskModal, setShowTaskModal] = useState(false)
  const [taskModalMode, setTaskModalMode] = useState('edit')
  const [showLotsModal, setShowLotsModal] = useState(false)
  const [showExportModal, setShowExportModal] = useState(false)
  const [showJalonsModal, setShowJalonsModal] = useState(false)
  const [showZonesModal, setShowZonesModal] = useState(false)
  const [showPeriodesModal, setShowPeriodesModal] = useState(false)
  const [showConnections, setShowConnections] = useState(true)
  const [newTaskDebut, setNewTaskDebut] = useState(null)
  const [lastUsedLotId, setLastUsedLotId] = useState(null)
  const [deletingTask, setDeletingTask] = useState(null)
  const [dragOverTaskId, setDragOverTaskId] = useState(null)
  const [showOptionsPanel, setShowOptionsPanel] = useState(false)
  const [drawMode, setDrawMode] = useState(false)
  const [createDefaults, setCreateDefaults] = useState(null)
  // Tâche touchée sur la timeline, repérée aussi dans la sidebar
  const [tacheSelectionneeId, setTacheSelectionneeId] = useState(null)
  // Vue Détail d'une zone ou d'un lot (sous-tâches), dans l'adresse : `?detail=zone:<id>`
  const [parametres, setParametres] = useSearchParams()
  const detail = useMemo(() => lireDetail(parametres.get('detail')), [parametres])
  const ouvrirDetail = useCallback((cible) => {
    setParametres((p) => {
      const suite = new URLSearchParams(p)
      if (cible) suite.set('detail', ecrireDetail(cible))
      else suite.delete('detail')
      return suite
    })
  }, [setParametres])
  // Colonne `parent_id` (migration 093) : lue sur les tâches chargées
  const [sousTachesDisponibles, setSousTachesDisponibles] = useState(true)
  const savedScrollRef = useRef(0)

  const [colorMode, setColorMode] = useState(
    () => localStorage.getItem(`planning-color-mode-${affaireId}`) ?? 'lot'
  )
  useEffect(() => {
    localStorage.setItem(`planning-color-mode-${affaireId}`, colorMode)
  }, [colorMode, affaireId])

  const [groupMode, setGroupMode] = useState(
    () => localStorage.getItem(`planning-group-mode-${affaireId}`) ?? 'lot'
  )
  useEffect(() => {
    localStorage.setItem(`planning-group-mode-${affaireId}`, groupMode)
  }, [groupMode, affaireId])

  // Mode Résumé : une ligne par lot (ou par zone), consultation seule
  const [vueResume, setVueResume] = useState(
    () => localStorage.getItem(`planning-resume-${affaireId}`) === '1'
  )
  useEffect(() => {
    localStorage.setItem(`planning-resume-${affaireId}`, vueResume ? '1' : '0')
  }, [vueResume, affaireId])

  // Ligne d'avancement (ligne de pointage), éteinte par défaut
  const [ligneAvancement, setLigneAvancement] = useState(
    () => localStorage.getItem(`planning-ligne-avancement-${affaireId}`) === '1'
  )
  useEffect(() => {
    localStorage.setItem(`planning-ligne-avancement-${affaireId}`, ligneAvancement ? '1' : '0')
  }, [ligneAvancement, affaireId])

  const [viewMode, setViewMode] = useState(
    () => localStorage.getItem(`planning-view-mode-${affaireId}`) ?? 'day'
  )
  useEffect(() => {
    localStorage.setItem(`planning-view-mode-${affaireId}`, viewMode)
  }, [viewMode, affaireId])

  const [zoomLevel, setZoomLevel] = useState(
    () => parseFloat(localStorage.getItem(`planning-zoom-${affaireId}`) ?? '1')
  )
  useEffect(() => {
    localStorage.setItem(`planning-zoom-${affaireId}`, zoomLevel.toString())
  }, [zoomLevel, affaireId])

  const {
    zones: zonesBrutes, createZone, updateZone, deleteZone, reorderZones,
    refetch: refetchZones,
  } = usePlanningZones(affaireId)

  // Ordre d'affichage des zones : `ordre` fait foi partout — lignes groupées,
  // couleurs, légende et exports — pour que l'écran et le papier concordent.
  const zones = useMemo(() => trierZones(zonesBrutes), [zonesBrutes])
  const {
    segments, addSegment, updateSegment, updateSegmentLocal, deleteSegment, getSegmentsForTache,
    replaceSegments, refetch: refetchSegments, loading: segmentsEnChargement,
  } = usePlanningSegments(affaireId)
  const {
    dependances, addDependance, deleteDependance, updateLags, replaceDependances, refetch: refetchDependances,
  } = usePlanningDependances(affaireId)

  // ── Historique annuler / rétablir ───────────────────────────────────────────
  const historique = useUndoRedo(20)
  const {
    saveSnapshot, beginPending, commitPending, cancelPending, retirerDernier,
    undo, redo, reset: resetHistorique, canUndo, canRedo,
  } = historique

  // Copie de surface : les propriétés d'une tâche sont toutes primitives.
  // Les liens de planning_dependances en font partie : leur écart change quand
  // on déplace une tâche liée, et la base les supprime avec leur tâche.
  const takeSnapshot = useCallback((label = '') => ({
    tasks: tasks.map((t) => ({ ...t })),
    segments: segments.map((sg) => ({ ...sg })),
    dependances: dependances.map((d) => ({ ...d })),
    // Leur date suit un décalage du planning : l'annuler doit la rétablir
    jalons: jalons.map((j) => ({ ...j })),
    label,
  }), [tasks, segments, dependances, jalons])
  const {
    periodes, addPeriode, updatePeriode, deletePeriode, loading: periodesEnChargement,
  } = usePeriodesBloquees(affaireId)

  // Message d'échec d'une écriture, affiché au-dessus de la barre d'outils
  const [erreurEcriture, setErreurEcriture] = useState(null)
  // Écritures en cours : on n'annule pas pendant ce temps, sinon les écritures
  // de l'annulation et celles du geste se croisent sur les mêmes lignes.
  const ecrituresEnCours = useRef(0)

  const [rowHeight, setRowHeight] = useState(() => {
    const saved = parseInt(localStorage.getItem(`planning-row-height-${affaireId}`), 10)
    return ROW_HEIGHT_OPTIONS.some((o) => o.value === saved) ? saved : ROW_HEIGHT_DEFAUT
  })

  useEffect(() => {
    localStorage.setItem(`planning-row-height-${affaireId}`, String(rowHeight))
  }, [rowHeight, affaireId])

  // ── Ordre d'affichage (lot puis `ordre` au sein du lot) ─────────────────────────
  // La sidebar et la timeline doivent itérer les tâches dans le même ordre pour
  // que leurs lignes restent alignées ; `tasks` brut (ordre de fetch) reste utilisé
  // pour les opérations CRUD (find/filter/update).
  const sortedTasks = useMemo(() => {
    const lotOrder = lots.map((l) => l.id)
    return [...tasks].sort((a, b) => {
      const lotA = lotOrder.indexOf(a.lot_id)
      const lotB = lotOrder.indexOf(b.lot_id)
      if (lotA !== lotB) return lotA - lotB
      return (a.ordre ?? 0) - (b.ordre ?? 0)
    })
  }, [tasks, lots])

  // ── Lignes d'affichage en mode "Par zone" (null en mode "Par lot", auquel cas
  // GanttSidebar/GanttTimeline conservent leur regroupement par lot habituel) ────
  // Sous-tâches (migration 093) : le planning général ne montre que les
  // tâches, la vue Détail d'une zone ou d'un lot y ajoute leurs sous-tâches.
  // L'avancement d'une mère se recalcule ici pour suivre un pointage avant
  // que la base l'ait fait.
  const meres = useMemo(() => new Set(enfantsParMere(tasks).keys()), [tasks])
  const tachesAffichage = useMemo(() => avecMeresCalculees(sortedTasks), [sortedTasks])
  const tachesGeneral = useMemo(() => tachesGenerales(tachesAffichage), [tachesAffichage])
  const tachesVue = detail ? tachesAffichage : tachesGeneral

  const rows = useMemo(
    () => (detail
      ? lignesDetail({ tasks: tachesAffichage, segments, zones, lots, detail })
      : groupMode === 'zone' ? buildRowsByZone(tachesGeneral, zones, segments) : null),
    [detail, groupMode, tachesAffichage, tachesGeneral, zones, lots, segments]
  )

  // Export de la vue Détail : ses lignes (sous-tâches marquées en retrait) et
  // ses seules tâches, pour que la période proposée soit celle de la zone
  const exportDetail = useMemo(() => {
    if (!detail || !rows) return null
    const lignes = rows.map((r) => (r.type === 'task-row' && r.niveau > 0
      ? { ...r, displayName: `\u2003└ ${r.displayName}` }
      : r))
    const ids = new Set(rows.filter((r) => r.type === 'task-row').map((r) => r.task.id))
    return { titre: rows[0]?.displayName ?? '', lignes, taches: tachesAffichage.filter((t) => ids.has(t.id)) }
  }, [detail, rows, tachesAffichage])

  // Lignes du résumé : le même calcul que le PDF et l'Excel
  const lignesResume = useMemo(
    () => (vueResume && !detail
      ? resumePlanning({
          tasks: tachesGeneral, segments, lots, zones, periodes,
          groupMode: groupMode === 'zone' && zones.length > 0 ? 'zone' : 'lot',
        })
      : null),
    [vueResume, detail, tachesGeneral, segments, lots, zones, periodes, groupMode]
  )

  // ── Scroll sync ───────────────────────────────────────────────────────────────
  const sidebarRef = useRef(null)
  const timelineRef = useRef(null)
  const isScrolling = useRef(null)

  const syncScroll = useCallback((source, scrollTop) => {
    if (isScrolling.current && isScrolling.current !== source) return
    isScrolling.current = source
    if (source === 'sidebar' && timelineRef.current) {
      timelineRef.current.scrollTop = scrollTop
    } else if (source === 'timeline' && sidebarRef.current) {
      sidebarRef.current.scrollTop = scrollTop
    }
    requestAnimationFrame(() => { isScrolling.current = null })
  }, [])

  // ── Hauteur de la barre de défilement horizontale de la timeline ───────────────
  // La sidebar n'en a pas : sans cette marge, en bas de défilement ses dernières
  // lignes restaient décalées de la hauteur de la barre (Windows, ou macOS réglé
  // pour toujours afficher les barres).
  const [margeDefilement, setMargeDefilement] = useState(0)
  useEffect(() => {
    const el = timelineRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setMargeDefilement(el.offsetHeight - el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [isLoading, error])

  // ── Zoom molette (⌘/Ctrl + molette), centré sur le curseur ─────────────────────
  // En vue jour, la géométrie dépend de `dayWidth` ; en vue semaine/mois, de `zoomLevel`.
  const [showZoomToast, setShowZoomToast] = useState(false)
  const zoomToastTimer = useRef(null)

  useEffect(() => {
    const el = timelineRef.current
    if (!el) return

    const handleWheel = (e) => {
      if (!e.metaKey && !e.ctrlKey) return
      e.preventDefault()
      e.stopPropagation()

      const rect = el.getBoundingClientRect()
      const cursorX = e.clientX - rect.left
      const scrollRatio = el.scrollWidth > 0 ? (el.scrollLeft + cursorX) / el.scrollWidth : 0
      const delta = e.deltaY > 0 ? -1 : 1

      if (viewMode === 'day') {
        setDayWidth((w) => Math.min(DAY_WIDTH_MAX, Math.max(DAY_WIDTH_MIN, w + delta * 3)))
      } else {
        setZoomLevel((z) => Math.min(ZOOM_LEVEL_MAX, Math.max(ZOOM_LEVEL_MIN, Math.round((z + delta * 0.15) * 100) / 100)))
      }

      requestAnimationFrame(() => {
        if (timelineRef.current) {
          const newScrollLeft = scrollRatio * timelineRef.current.scrollWidth - cursorX
          timelineRef.current.scrollLeft = Math.max(0, newScrollLeft)
        }
      })

      setShowZoomToast(true)
      clearTimeout(zoomToastTimer.current)
      zoomToastTimer.current = setTimeout(() => setShowZoomToast(false), 1500)
    }

    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  // `isLoading`/`error` : le composant retourne un spinner/écran d'erreur (sans le
  // div scrollable) tant que ces états sont actifs, donc `timelineRef.current` vaut
  // encore `null` lors du premier passage de cet effet — sans ces dépendances, il ne
  // se relance jamais une fois le vrai DOM monté et le listener n'est jamais attaché.
  }, [viewMode, isLoading, error])

  useEffect(() => () => clearTimeout(zoomToastTimer.current), [])

  // ── Zoom au pincement (iPad), mêmes bornes que la molette ───────────────────────
  usePincementZoom(timelineRef, {
    actif: !isLoading && !error,
    lire: () => (viewMode === 'day' ? dayWidth : zoomLevel),
    appliquer: (v) => (viewMode === 'day' ? setDayWidth(v) : setZoomLevel(v)),
    min: viewMode === 'day' ? DAY_WIDTH_MIN : ZOOM_LEVEL_MIN,
    max: viewMode === 'day' ? DAY_WIDTH_MAX : ZOOM_LEVEL_MAX,
    pas: viewMode === 'day' ? 0.5 : 0.01,
    surZoom: () => {
      setShowZoomToast(true)
      clearTimeout(zoomToastTimer.current)
      zoomToastTimer.current = setTimeout(() => setShowZoomToast(false), 1500)
    },
  })

  // ── Pan (clic molette + glisser) ────────────────────────────────────────────────
  const [isPanning, setIsPanning] = useState(false)
  const panStartRef = useRef({ x: 0, scrollLeft: 0 })

  const handleTimelineMouseDown = useCallback((e) => {
    if (e.button !== 1) return
    e.preventDefault()
    if (!timelineRef.current) return
    panStartRef.current = { x: e.clientX, scrollLeft: timelineRef.current.scrollLeft }
    setIsPanning(true)
  }, [])

  useEffect(() => {
    if (!isPanning) return

    const handleMouseMove = (e) => {
      if (!timelineRef.current) return
      const dx = e.clientX - panStartRef.current.x
      timelineRef.current.scrollLeft = panStartRef.current.scrollLeft - dx
    }
    const handleMouseUp = (e) => {
      if (e.button !== 1) return
      setIsPanning(false)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isPanning])

  // ── Mode dessin (créer une tâche par cliquer-glisser) — quitter avec Échap ─────
  useEffect(() => {
    if (!drawMode) return
    const handleKey = (e) => { if (e.key === 'Escape') setDrawMode(false) }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [drawMode])

  // ── Data fetching ──────────────────────────────────────────────────────────────
  //
  // L'écran de chargement n'apparaît qu'au premier chargement d'une affaire :
  // il démonte tout l'arbre (modales ouvertes, défilement vertical remis en haut).
  const dejaCharge = useRef(false)
  const affaireCourante = useRef(affaireId)

  const fetchAllData = useCallback(async () => {
    if (!dejaCharge.current) setIsLoading(true)
    setError(null)
    const [
      { data: resLots, error: lotsErr },
      { data: resTaches, error: tachesErr },
      { data: resJalons },
    ] = await Promise.all([
      supabase.from('lots').select('*').eq('affaire_id', affaireId).order('numero'),
      supabase.from('planning').select('*').eq('affaire_id', affaireId).order('id'),
      supabase.from('planning_jalons').select('*').eq('affaire_id', affaireId).order('date'),
    ])

    // Réponse d'une affaire qu'on a quittée entre-temps : on l'ignore
    if (affaireCourante.current !== affaireId) return

    if (lotsErr || tachesErr) {
      setError(lotsErr?.message ?? tachesErr?.message ?? 'Erreur de chargement')
      setIsLoading(false)
      return
    }

    setLots((resLots ?? []).map((l) => ({
      ...l,
      num_lot: numeroLot(l, { minimum: 2 }),
      couleur: l.couleur ?? '#E8602C',
    })))

    if (resTaches) {
      if (resTaches.length > 0) setSousTachesDisponibles('parent_id' in resTaches[0])
      setTasks(resTaches.map((t) => ({
        ...t,
        debut: typeof t.debut === 'string' ? t.debut.split('T')[0] : formatDateISO(new Date(t.debut)),
        duree: Number(t.duree),
        avancement: Number(t.avancement ?? 0),
        lag_days: t.lag_days != null ? Number(t.lag_days) : 0,
      })))
    }
    setJalons(resJalons ?? [])
    dejaCharge.current = true
    setIsLoading(false)
  }, [affaireId])

  useEffect(() => {
    affaireCourante.current = affaireId
    dejaCharge.current = false
    fetchAllData()
  }, [affaireId, fetchAllData])

  // Échéances partagées avec Notion (migration 071) : synchronisées à
  // l'ouverture et après chaque changement ; une carte à plusieurs dates
  // verrouille son échéance (elle se modifie dans Notion)
  const notion = useEcheancesNotion({
    affaireId, codeAffaire: affaire?.code_affaire, origine: 'chantier', jalons,
    pret: !isLoading && !lectureSeule, onChangementsApp: fetchAllData,
  })
  const jalonsAffiches = useMemo(() => jalons.map((j) => ({
    ...j, notion: notion.lies.has(j.id), notionVerrou: notion.verrouilles.has(j.id),
  })), [jalons, notion])

  // Recharge tout ce qu'une écriture ratée a pu laisser faux en local
  const rechargerTout = useCallback(async () => {
    await Promise.all([fetchAllData(), refetchSegments(), refetchDependances()])
  }, [fetchAllData, refetchSegments, refetchDependances])

  const signalerEchec = useCallback(async (contexte, message) => {
    console.error(`${contexte} —`, message)
    setErreurEcriture(`${contexte} : ${message}`)
    await rechargerTout()
  }, [rechargerTout])

  // L'état entier est rechargé quand on change d'affaire : l'historique
  // précédent ne s'applique plus à rien.
  useEffect(() => { resetHistorique() }, [affaireId, resetHistorique])

  // ── Application et persistance d'une cascade ───────────────────────────────────
  //
  // `cascades` est une Map<cléEntité, { type, id, debut }> : une seule entrée par
  // entité, donc jamais deux écritures concurrentes sur la même ligne.

  // Mise à jour optimiste du state — appliquée AVANT toute écriture Supabase, en
  // un seul setTasks pour ne pas afficher d'état intermédiaire.
  const applyCascadeLocally = useCallback((cascades, ownChanges) => {
    setTasks((prev) => prev.map((t) => {
      const own = ownChanges?.[t.id]
      const cascade = cascades.get(entityKey('task', t.id))
      if (!own && !cascade) return t
      return {
        ...t, ...(own ?? {}),
        ...(cascade ? { debut: cascade.debut, ...(cascade.enveloppe ? { duree: cascade.duree } : {}) } : {}),
      }
    }))
    cascades.forEach((u) => {
      if (u.type === 'segment') updateSegmentLocal(u.id, { date_debut: u.debut })
    })
  }, [updateSegmentLocal])

  // Persistance : toutes les lignes en parallèle (lignes distinctes, pas de race)
  const persistCascade = useCallback(async (cascades, ownWrites = []) => {
    ecrituresEnCours.current++
    try {
      const results = await Promise.all([
        ...ownWrites,
        ...[...cascades.values()].map((u) =>
          u.type === 'segment'
            ? updateSegment(u.id, { date_debut: u.debut })
            : supabase.from('planning').update(u.enveloppe ? { debut: u.debut, duree: u.duree } : { debut: u.debut }).eq('id', u.id)
        ),
      ])
      const failed = results.find((r) => r?.error)
      if (failed?.error) {
        await signalerEchec('Enregistrement impossible', failed.error.message)
        return false
      }
      return true
    } finally {
      ecrituresEnCours.current--
    }
  }, [updateSegment, signalerEchec])

  // Mères recalées sur leurs sous-tâches, et ce qui suit d'elles, après un
  // changement qui ne passe pas par la propagation (décalage, fermetures,
  // sous-tâche supprimée). Complète `cascades` et la rend.
  const avecEnveloppes = useCallback((cascades, tachesApres, periodesApres = periodes) => {
    recalerEnveloppes(tachesApres, periodesApres).forEach((u, cle) => {
      cascades.set(cle, u)
      propagateAllDependencies({
        tasks: tachesApres, segments, dependances, periodes: periodesApres,
        changedType: 'task', changedId: u.id, newDebut: u.debut, newDuree: u.duree,
        deplacerSousTaches: false,
      }).forEach((v, k) => { if (k !== cle) cascades.set(k, v) })
    })
    return cascades
  }, [segments, dependances, periodes])

  // ── Task save ─────────────────────────────────────────────────────────────────
  const handleSaveTask = async (taskData) => {
    const payload = {
      num_tache: taskData.num_tache,
      nom: taskData.nom,
      debut: taskData.debut,
      duree: taskData.duree,
      avancement: taskData.avancement ?? 0,
      lot_id: taskData.lot_id ?? null,
      zone_id: taskData.zone_id ?? null,
      depends_on: taskData.depends_on ?? null,
      lag_days: taskData.lag_days ?? 0,
      affaire_id: affaireId,
      // Délai avant : la modale n'a plus de case « activer », une durée > 0 suffit.
      // `appro_actif` reste la colonne qui pilote l'affichage de la barre.
      appro_actif: (taskData.appro_duree ?? 0) > 0,
      appro_duree: (taskData.appro_duree ?? 0) > 0 ? taskData.appro_duree : null,
      appro_materiau: (taskData.appro_duree ?? 0) > 0 ? (taskData.appro_materiau ?? null) : null,
      // Délai après
      delai_apres: taskData.delai_apres ?? 0,
      label_apres: (taskData.delai_apres ?? 0) > 0 ? (taskData.label_apres ?? null) : null,
      // Envoyée seulement pour une sous-tâche : une base sans la 093 refuserait la colonne
      ...(taskData.parent_id != null ? { parent_id: taskData.parent_id } : {}),
    }
    const ancienneTache = taskModalMode === 'create' ? null : tasks.find((t) => t.id === taskData.id)
    // Une mère : durée et avancement viennent de ses sous-tâches
    const estMere = ancienneTache != null && meres.has(ancienneTache.id)
    if (estMere) {
      payload.duree = ancienneTache.duree
      delete payload.avancement
    }
    // Une tâche ne démarre ni un week-end ni pendant une fermeture
    payload.debut = formatDateISO(skipBlockedPeriods(parseDate(payload.debut), periodes))
    // Un écart saisi replace la tâche ; un début modifié ou un nouveau parent
    // recalcule l'écart — en création comme en modification.
    const parent = tasks.find((t) => t.id === payload.depends_on)
    Object.assign(payload, reconcilierLienHistorique(
      ancienneTache, { ...payload, lag_propose: taskData.lag_propose }, parent, periodes
    ))
    // Tâche changée de lot : elle passe en fin du nouveau lot
    const finDeLot = (lotId) => Math.max(-1, ...tasks.filter((t) => t.lot_id === lotId && t.id !== taskData.id)
      .map((t) => t.ordre ?? 0)) + 1
    if (ancienneTache && ancienneTache.lot_id !== payload.lot_id && payload.parent_id == null) payload.ordre = finDeLot(payload.lot_id)
    // Instantané pris seulement si l'enregistrement modifie réellement la tâche :
    // valider la modale sans rien changer ne doit pas consommer une étape
    // d'historique, sinon le Ctrl+Z suivant paraîtrait sans effet.
    const modifie = taskModalMode === 'create' || !ancienneTache
      || Object.keys(payload).some((c) => (ancienneTache[c] ?? null) !== (payload[c] ?? null))
    if (modifie) {
      saveSnapshot(takeSnapshot(
        taskModalMode === 'create' ? 'Nouvelle tâche' : `Modification « ${taskData.nom} »`
      ))
    }

    if (taskModalMode === 'create' && payload.parent_id != null) {
      // Sous-tâche : à la suite de ses sœurs, puis la mère reprend l'enveloppe
      // de ses sous-tâches et décale ce qui la suit
      const soeurs = tasks.filter((t) => t.parent_id === payload.parent_id)
      const ordre = Math.max(-1, ...soeurs.map((t) => t.ordre ?? 0)) + 1
      const { data: creee, error } = await supabase.from('planning')
        .insert([{ ...payload, ordre }]).select().single()
      if (error) {
        retirerDernier()
        throw new Error(error.message)
      }
      const nouvelle = { ...creee, debut: payload.debut, duree: Number(payload.duree), avancement: Number(creee.avancement ?? 0) }
      const avec = [...tasks, nouvelle]
      const cascades = propagateAllDependencies({
        tasks: avec, segments, dependances, periodes,
        changedType: 'task', changedId: nouvelle.id, newDebut: nouvelle.debut, newDuree: nouvelle.duree,
        deplacerSousTaches: false,
      })
      retirerPropre(cascades, nouvelle.id)
      if (cascades.size > 0) {
        applyCascadeLocally(cascades)
        if (!await persistCascade(cascades)) throw new Error('Sous-tâche créée, mais la tâche mère n’a pas pu suivre')
      }
    } else if (taskModalMode === 'create') {
      // Ajoute la tâche à la fin de son lot (après la plus grande valeur
      // d'`ordre`, un simple comptage pouvant reprendre une valeur existante)
      const { error } = await supabase.from('planning').insert([{ ...payload, ordre: finDeLot(payload.lot_id) }])
      if (error) {
        retirerDernier()
        throw new Error(error.message)
      }
    } else {
      // Même propagation que le drag : calculée en local depuis l'état courant
      // AVANT toute écriture, puis persistée avec la tâche dans le même lot
      // d'appels parallèles. Une modification qui ne déplace pas la fin de la
      // tâche (renommage, avancement…) ne déclenche aucune cascade.
      const ancienne = tasks.find((t) => t.id === taskData.id)
      // Une sous-tâche ou une mère passe toujours par la propagation : même un
      // début seul déplacé change l'enveloppe, ou les sous-tâches
      const hierarchie = ancienne != null && (ancienne.parent_id != null || meres.has(ancienne.id))
      const cascades = (ancienne && (hierarchie || endDateChanged(ancienne, payload)))
        ? propagateAllDependencies({
            tasks, segments, dependances, periodes,
            changedType: 'task', changedId: taskData.id,
            newDebut: payload.debut, newDuree: payload.duree,
          })
        : new Map()
      const propre = retirerPropre(cascades, taskData.id)
      if (propre) Object.assign(payload, propre)
      // Une mère changée de lot ou de zone emmène ses sous-tâches
      const suiveuses = estMere && (ancienne.lot_id !== payload.lot_id || ancienne.zone_id !== payload.zone_id)
        ? tasks.filter((t) => t.parent_id === ancienne.id).map((t) => t.id)
        : []

      applyCascadeLocally(cascades, {
        [taskData.id]: { debut: payload.debut, duree: payload.duree, delai_apres: payload.delai_apres },
        ...Object.fromEntries(suiveuses.map((id) => [id, { lot_id: payload.lot_id, zone_id: payload.zone_id }])),
      })

      const ok = await persistCascade(cascades, [
        supabase.from('planning').update(payload).eq('id', taskData.id),
        ...(suiveuses.length
          ? [supabase.from('planning').update({ lot_id: payload.lot_id, zone_id: payload.zone_id }).in('id', suiveuses)]
          : []),
        ...(payload.debut !== ancienne?.debut
          ? updateLags(lagsDependancesCible({
              type: 'task', id: taskData.id, debut: payload.debut, tasks, segments, dependances, periodes,
            }))
          : []),
      ])
      if (!ok) {
        if (modifie) retirerDernier()
        throw new Error('Échec de l’enregistrement de la tâche')
      }
    }
    if (taskData.lot_id) setLastUsedLotId(taskData.lot_id)
    await fetchAllData()
  }

  // ── Duplication (menu radial) ─────────────────────────────────────────────────
  // La copie se place juste sous l'original, démarre le jour ouvré qui suit sa
  // fin et repart à 0 % ; elle n'hérite pas de ses liens, qui la feraient
  // démarrer avec l'original.
  const handleDuplicateTask = useCallback(async (task) => {
    const debut = addWorkingDaysBlocked(dernierJourTache(task.debut, task.duree, periodes), 1, periodes)
    const duLot = tasks.filter((t) => t.lot_id === task.lot_id)
    const numero = String(Math.max(0, ...duLot.map((t) => parseInt(t.num_tache, 10) || 0)) + 1).padStart(2, '0')
    const ordre = (task.ordre ?? 0) + 1
    const suivantes = duLot.filter((t) => t.id !== task.id && (t.ordre ?? 0) >= ordre)

    saveSnapshot(takeSnapshot(`Duplication « ${task.nom} »`))
    const resultats = await Promise.all([
      supabase.from('planning').insert([{
        affaire_id: affaireId, lot_id: task.lot_id ?? null, zone_id: task.zone_id ?? null,
        num_tache: numero, nom: `${task.nom} (copie)`, ordre,
        debut: formatDateISO(debut), duree: task.duree, avancement: 0,
        depends_on: null, lag_days: 0,
        appro_actif: task.appro_actif ?? false, appro_duree: task.appro_duree ?? null,
        appro_materiau: task.appro_materiau ?? null,
        delai_apres: task.delai_apres ?? 0, label_apres: task.label_apres ?? null,
      }]),
      ...suivantes.map((t) => supabase.from('planning').update({ ordre: (t.ordre ?? 0) + 1 }).eq('id', t.id)),
    ])
    const echec = resultats.find((r) => r.error)
    if (echec) {
      retirerDernier()
      await signalerEchec('Duplication impossible', echec.error.message)
      return
    }
    await fetchAllData()
  }, [tasks, periodes, affaireId, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec, fetchAllData])

  // ── Task delete ────────────────────────────────────────────────────────────────
  const handleDeleteTask = async (taskId) => {
    const tache = tasks.find((t) => t.id === taskId)
    saveSnapshot(takeSnapshot(`Suppression « ${tache?.nom ?? ''} »`))
    const { error } = await supabase.from('planning').delete().eq('id', taskId)
    if (error) {
      retirerDernier()
      await signalerEchec('Suppression impossible', error.message)
      return false
    }
    // La base supprime en cascade les segments, les liens et les sous-tâches
    // de la tâche, mais ni le state local ni `fetchAllData` ne le voient : on
    // les recharge.
    const supprimees = [taskId, ...tasks.filter((t) => t.parent_id === taskId).map((t) => t.id)]
    const segmentsSupprimes = segments.filter((sg) => supprimees.includes(sg.tache_id)).map((sg) => sg.id)
    replaceSegments(segments.filter((sg) => !supprimees.includes(sg.tache_id)))
    replaceDependances(dependances.filter((d) => !supprimees.includes(d.source_tache_id) && !supprimees.includes(d.cible_tache_id)
      && !segmentsSupprimes.includes(d.source_segment_id) && !segmentsSupprimes.includes(d.cible_segment_id)))
    // Sous-tâche supprimée : sa mère reprend l'enveloppe des autres (la
    // dernière supprimée, elle redevient une tâche ordinaire, à ses dates)
    if (tache?.parent_id != null) {
      const restantes = tasks.filter((t) => t.id !== taskId)
      const cascades = avecEnveloppes(new Map(), restantes)
      if (cascades.size > 0) {
        applyCascadeLocally(cascades)
        await persistCascade(cascades)
      }
    }
    await fetchAllData()
    return true
  }

  const handleConfirmDeleteTask = async () => {
    if (!deletingTask) return
    const ok = await handleDeleteTask(deletingTask.id)
    setDeletingTask(null)
    if (ok) handleCloseTaskModal()
  }

  // ── Dépendances ────────────────────────────────────────────────────────────────
  // Chaque action sur un lien a sa propre étape d'historique : sans elle, le
  // Ctrl+Z suivant la défaisait en même temps que l'action précédente.
  const handleDependencyCreate = useCallback(async (fromTaskId, toTaskId, lagDays) => {
    if (lienInterdit(tasks, fromTaskId, toTaskId)) { setErreurEcriture(LIEN_INTERDIT); return }
    saveSnapshot(takeSnapshot('Nouveau lien'))
    setTasks((prev) => prev.map((t) =>
      t.id === toTaskId ? { ...t, depends_on: fromTaskId, lag_days: lagDays } : t
    ))
    const { error } = await supabase
      .from('planning')
      .update({ depends_on: fromTaskId, lag_days: lagDays })
      .eq('id', toTaskId)
    if (error) { retirerDernier(); await signalerEchec('Création du lien impossible', error.message) }
  }, [tasks, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleDependencyDelete = useCallback(async (fromTaskId, toTaskId) => {
    saveSnapshot(takeSnapshot('Suppression d’un lien'))
    setTasks((prev) => prev.map((t) =>
      t.id === toTaskId && t.depends_on === fromTaskId
        ? { ...t, depends_on: null, lag_days: 0 }
        : t
    ))
    const { error } = await supabase
      .from('planning')
      .update({ depends_on: null, lag_days: 0 })
      .eq('id', toTaskId)
    if (error) { retirerDernier(); await signalerEchec('Suppression du lien impossible', error.message) }
  }, [saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleLienEtenduCreate = useCallback(async (lien) => {
    if (lienInterdit(tasks, lien.source_tache_id, lien.cible_tache_id)) { setErreurEcriture(LIEN_INTERDIT); return }
    saveSnapshot(takeSnapshot('Nouveau lien'))
    const { error } = await addDependance(lien)
    if (error) { retirerDernier(); await signalerEchec('Création du lien impossible', error.message) }
  }, [tasks, addDependance, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleLienEtenduDelete = useCallback(async (id) => {
    saveSnapshot(takeSnapshot('Suppression d’un lien'))
    const { error } = await deleteDependance(id)
    if (error) { retirerDernier(); await signalerEchec('Suppression du lien impossible', error.message) }
  }, [deleteDependance, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  // ── Drag/resize avec propagation en cascade ────────────────────────────────────
  const handleTaskUpdate = useCallback(async (taskId, changes) => {
    const movedTask = tasks.find((t) => t.id === taskId)
    if (!movedTask) return

    // L'état local n'a pas encore bougé : le glissement est tenu par la timeline
    // jusqu'au relâchement, l'instantané pris ici est donc bien celui d'avant.
    saveSnapshot(takeSnapshot(
      changes.duree != null && changes.debut == null
        ? `Redimensionnement « ${movedTask.nom} »`
        : `Déplacement « ${movedTask.nom} »`
    ))

    const newDebut = changes.debut ?? movedTask.debut
    const newDuree = changes.duree ?? movedTask.duree

    // Tâche déplacée à la main : ses liens entrants prennent l'écart
    // correspondant à sa nouvelle position, sinon elle reviendrait à l'ancienne
    // au prochain décalage de son prédécesseur.
    let finalChanges = changes
    let lagsEntrants = []
    if (changes.debut && changes.debut !== movedTask.debut) {
      const parentTask = tasks.find((t) => t.id === movedTask.depends_on)
      if (parentTask) {
        const { lag_days } = reconcilierLienHistorique(movedTask, { ...movedTask, debut: newDebut }, parentTask, periodes)
        finalChanges = { ...changes, lag_days }
      }
      lagsEntrants = lagsDependancesCible({
        type: 'task', id: taskId, debut: newDebut, tasks, segments, dependances, periodes,
      })
    }

    // Scénario resize gauche : le début recule et la durée augmente d'autant, donc
    // la date de fin ne bouge pas — aucune dépendance n'est affectée.
    // Une sous-tâche ou une mère passe toujours par la propagation : un début
    // seul déplacé change l'enveloppe de la mère, ou emmène les sous-tâches
    const hierarchie = movedTask.parent_id != null || meres.has(taskId)
    const cascades = (hierarchie || endDateChanged(movedTask, { ...movedTask, debut: newDebut, duree: newDuree }))
      ? propagateAllDependencies({
          tasks, segments, dependances, periodes,
          changedType: 'task', changedId: taskId, newDebut, newDuree,
        })
      : new Map()
    const propre = retirerPropre(cascades, taskId)
    if (propre) finalChanges = { ...finalChanges, ...propre }

    applyCascadeLocally(cascades, {
      [taskId]: {
        debut: propre?.debut ?? newDebut, duree: propre?.duree ?? newDuree,
        ...(finalChanges.lag_days != null ? { lag_days: finalChanges.lag_days } : {}),
      },
    })

    await persistCascade(cascades, [
      supabase.from('planning').update(finalChanges).eq('id', taskId),
      ...updateLags(lagsEntrants),
    ])
  }, [tasks, meres, segments, dependances, periodes, applyCascadeLocally, persistCascade, updateLags, saveSnapshot, takeSnapshot])

  // ── Déplacement / redimensionnement d'un segment, avec propagation ─────────────
  // `changes` : { date_debut?, duree_jours? } — un déplacement ne change que la
  // date, un resize peut changer les deux.
  // Le glissement d'un segment modifie l'état local à chaque frame (cf.
  // updateSegmentLocal) : l'instantané doit être pris au mousedown. Il n'entre
  // dans l'historique qu'ici, une fois le geste abouti — un simple clic sur un
  // segment ne laisse donc pas d'entrée vide.
  const handleSegmentDragBegin = useCallback((label) => {
    beginPending(takeSnapshot(label))
    setGesteSegment(true)
  }, [beginPending, takeSnapshot])

  const handleSegmentDragCancel = useCallback(() => {
    cancelPending()
    setGesteSegment(false)
  }, [cancelPending])

  // `avant` : dates du segment au début du geste. L'état local a déjà suivi
  // la souris, le comparer à `seg` ne détecterait jamais de déplacement.
  const enregistrerSegment = useCallback(async (seg, changes, avant) => {
    const segmentId = seg.id
    const newDebut = changes.date_debut ?? seg.date_debut
    const newDuree = changes.duree_jours ?? seg.duree_jours

    const cascades = propagateAllDependencies({
      tasks, segments, dependances, periodes,
      changedType: 'segment', changedId: segmentId,
      newDebut, newDuree,
    })

    applyCascadeLocally(cascades)

    return persistCascade(cascades, [
      updateSegment(segmentId, changes),
      ...(changes.date_debut && changes.date_debut !== (avant?.date_debut ?? seg.date_debut)
        ? updateLags(lagsDependancesCible({
            type: 'segment', id: segmentId, debut: newDebut, tasks, segments, dependances, periodes,
          }))
        : []),
    ])
  }, [tasks, segments, dependances, periodes, updateSegment, updateLags, applyCascadeLocally, persistCascade])

  const handleSegmentCommit = useCallback(async (segmentId, changes, avant) => {
    const seg = segments.find((s) => s.id === segmentId)
    setGesteSegment(false)
    if (!seg) return
    commitPending()
    await enregistrerSegment(seg, changes, avant)
  }, [segments, commitPending, enregistrerSegment])

  // ── Segments modifiés depuis la modale de tâche ────────────────────────────────
  // Mêmes règles que sur la timeline : une étape d'historique, et une date ou
  // une durée modifiées décalent les suivantes et mettent à jour les écarts.
  const handleSegmentAjout = useCallback(async (tacheId, data) => {
    saveSnapshot(takeSnapshot('Nouveau segment'))
    const { error } = await addSegment(tacheId, {
      ...data, date_debut: formatDateISO(skipBlockedPeriods(parseDate(data.date_debut), periodes)),
    })
    if (error) { retirerDernier(); await signalerEchec('Ajout du segment impossible', error.message) }
  }, [addSegment, periodes, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleSegmentModif = useCallback(async (segmentId, changes) => {
    const seg = segments.find((s) => s.id === segmentId)
    if (!seg) return
    const aChange = Object.keys(changes).some((c) => (seg[c] ?? null) !== (changes[c] ?? null))
    if (!aChange) return
    saveSnapshot(takeSnapshot('Modification d’un segment'))
    if (changes.date_debut != null || changes.duree_jours != null) {
      const corriges = changes.date_debut != null
        ? { ...changes, date_debut: formatDateISO(skipBlockedPeriods(parseDate(changes.date_debut), periodes)) }
        : changes
      if (!await enregistrerSegment(seg, corriges)) retirerDernier()
      return
    }
    const { error } = await updateSegment(segmentId, changes)
    if (error) { retirerDernier(); await signalerEchec('Modification du segment impossible', error.message) }
  }, [segments, periodes, enregistrerSegment, updateSegment, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleSegmentSuppression = useCallback(async (segmentId) => {
    saveSnapshot(takeSnapshot('Suppression d’un segment'))
    const { error } = await deleteSegment(segmentId)
    if (error) { retirerDernier(); await signalerEchec('Suppression du segment impossible', error.message); return }
    // Liens supprimés en cascade par la base
    replaceDependances(dependances.filter((d) => d.source_segment_id !== segmentId && d.cible_segment_id !== segmentId))
  }, [deleteSegment, dependances, replaceDependances, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  // ── Zones ─────────────────────────────────────────────────────────────────────
  // La base remet `zone_id` à null sur les tâches et segments de la zone
  // supprimée ; sans le faire aussi en local, ils disparaissaient du groupement
  // par zone et un enregistrement suivant échouait sur la clé étrangère.
  const handleZoneSuppression = useCallback(async (id) => {
    const resultat = await deleteZone(id)
    if (resultat?.error) return resultat
    setTasks((prev) => prev.map((t) => (t.zone_id === id ? { ...t, zone_id: null } : t)))
    replaceSegments(segments.map((sg) => (sg.zone_id === id ? { ...sg, zone_id: null } : sg)))
    return resultat
  }, [deleteZone, segments, replaceSegments])

  // ── Périodes ──────────────────────────────────────────────────────────────────
  // Une fermeture ajoutée, modifiée ou supprimée allonge ou raccourcit les
  // barres qu'elle traverse : les tâches liées sont recalées dans la foulée.
  const recalerApresPeriodes = useCallback(async (nouvellesPeriodes, label) => {
    const cascades = propagerDepuisRacines({ tasks, segments, dependances, periodes: nouvellesPeriodes })
    // Une fermeture change la durée ouvrée des sous-tâches qu'elle traverse :
    // les mères reprennent leur enveloppe
    avecEnveloppes(cascades, appliquerCascade(tasks, cascades), nouvellesPeriodes)
    if (cascades.size === 0) return
    saveSnapshot(takeSnapshot(label))
    applyCascadeLocally(cascades)
    if (!await persistCascade(cascades)) retirerDernier()
  }, [tasks, segments, dependances, avecEnveloppes, applyCascadeLocally, persistCascade, saveSnapshot, takeSnapshot, retirerDernier])

  // ── Décalage de tout le planning (report du démarrage) ──────────────────────
  // Une seule étape d'historique : tâches, segments, liens et jalons ensemble.
  // Les dates de l'affaire sont hors historique (autre table, autre écran).
  const [showDecalage, setShowDecalage] = useState(false)
  const handleDecalage = async (plan, datesAffaire) => {
    saveSnapshot(takeSnapshot('Décalage du planning'))
    const lagsTaches = Object.fromEntries(plan.lagsTaches.map((l) => [l.id, { lag_days: l.lag_days }]))
    const changements = avecEnveloppes(new Map(plan.changements), appliquerCascade(tasks, plan.changements))
    applyCascadeLocally(changements, lagsTaches)
    const dates = new Map(plan.jalons.map((j) => [j.id, j.date]))
    setJalons((prev) => prev.map((j) => (dates.has(j.id) ? { ...j, date: dates.get(j.id) } : j)))
    const ok = await persistCascade(changements, [
      ...plan.lagsTaches.map((l) => supabase.from('planning').update({ lag_days: l.lag_days }).eq('id', l.id)),
      ...updateLags(plan.lagsDependances),
      ...plan.jalons.map((j) => supabase.from('planning_jalons').update({ date: j.date }).eq('id', j.id)),
    ])
    if (!ok) { retirerDernier(); return }
    if (datesAffaire && onModifierAffaire) {
      const { error } = await onModifierAffaire(datesAffaire)
      if (error) setErreurEcriture(`Planning décalé, mais les dates de l’affaire n’ont pas pu être modifiées : ${error.message}`)
    }
    setShowDecalage(false)
  }

  // ── Import d'un planning venu d'une autre affaire ───────────────────────────
  // Les lignes arrivent à la suite de l'existant. L'instantané est pris avant
  // l'écriture : annuler les supprimera (le diff voit des lignes en trop).
  const [showImport, setShowImport] = useState(false)
  const [sourcesImport, setSourcesImport] = useState(null)

  const ouvrirImport = async () => {
    setShowImport(true)
    if (sourcesImport) return
    const { data, error } = await listerAffairesSources('planning', affaireId)
    if (error) { setErreurEcriture(`Impossible de lister les affaires : ${error.message}`); return }
    setSourcesImport(data)
  }

  const moteurImport = useMemo(() => ({
    libelle: 'planning de chantier',
    sources: sourcesImport?.sources ?? new Map(),
    charger: chargerPlanningSource,
    debutPropose: (source) => source.taches
      .map((t) => t.debut).filter(Boolean).sort()[0] ?? '',
    preparer: (source, debut) => preparerImport({
      source,
      existant: { taches: tasks, zones: zonesBrutes, lots },
      nouveauDebut: debut,
      periodes,
    }),
    lignesResume: (plan) => {
      const { resume } = plan
      const lignes = [`${resume.taches} tâche${resume.taches > 1 ? 's' : ''}`]
      if (resume.segments) lignes.push(`${resume.segments} segment${resume.segments > 1 ? 's' : ''}`)
      if (resume.liaisons + resume.dependances) lignes.push(`${resume.liaisons + resume.dependances} liaison${resume.liaisons + resume.dependances > 1 ? 's' : ''}`)
      if (resume.jalons) lignes.push(`${resume.jalons} échéance${resume.jalons > 1 ? 's' : ''}`)
      return lignes
    },
    avertissements: (plan) => {
      const avis = []
      if (plan.resume.lotsCrees) {
        avis.push(`${plan.resume.lotsCrees} lot${plan.resume.lotsCrees > 1 ? 's seront créés' : ' sera créé'} dans l’affaire : ils apparaîtront aussi au suivi financier, aux comptes rendus et aux OPR.`)
      }
      if (plan.resume.zonesCreees) {
        avis.push(`${plan.resume.zonesCreees} zone${plan.resume.zonesCreees > 1 ? 's seront créées' : ' sera créée'}.`)
      }
      return avis
    },
    ecartTexte: (plan) => {
      if (!plan.ecart) return null
      const n = Math.abs(plan.ecart)
      return `${plan.ecart > 0 ? '+' : '−'} ${n} jour${n > 1 ? 's' : ''} ouvré${n > 1 ? 's' : ''}`
    },
  }), [sourcesImport, tasks, zonesBrutes, lots, periodes])

  const handleImport = async (plan) => {
    saveSnapshot(takeSnapshot('Import d’un planning'))
    const { error } = await ecrireImport(affaireId, plan)
    if (error) { retirerDernier(); return { error } }
    await rechargerTout()
    await refetchZones()
    setShowImport(false)
    return {}
  }

  const handlePeriodeAjout = useCallback(async (data) => {
    const resultat = await addPeriode(data)
    if (!resultat.error && resultat.data) await recalerApresPeriodes([...periodes, resultat.data], 'Nouvelle période')
    return resultat
  }, [addPeriode, periodes, recalerApresPeriodes])

  const handlePeriodeModif = useCallback(async (id, changes) => {
    const resultat = await updatePeriode(id, changes)
    if (!resultat.error) {
      await recalerApresPeriodes(periodes.map((p) => (p.id === id ? { ...p, ...changes } : p)), 'Modification d’une période')
    }
    return resultat
  }, [updatePeriode, periodes, recalerApresPeriodes])

  const handlePeriodeSuppression = useCallback(async (id) => {
    const resultat = await deletePeriode(id)
    if (!resultat.error) await recalerApresPeriodes(periodes.filter((p) => p.id !== id), 'Suppression d’une période')
    return resultat
  }, [deletePeriode, periodes, recalerApresPeriodes])

  // ── Avancement inline ─────────────────────────────────────────────────────────
  // Appelé une fois la saisie terminée (sortie du champ ou Entrée), pas à
  // chaque frappe : une seule étape d'historique et une seule écriture.
  const handleAvancementChange = useCallback(async (taskId, value) => {
    const avancement = Math.max(0, Math.min(100, Math.round(Number(value) || 0)))
    const tache = tasks.find((t) => t.id === taskId)
    if (!tache || tache.avancement === avancement) return
    saveSnapshot(takeSnapshot('Avancement'))
    setTasks((prev) => prev.map((t) => t.id === taskId ? { ...t, avancement } : t))
    const { error } = await supabase.from('planning').update({ avancement }).eq('id', taskId)
    if (error) { retirerDernier(); await signalerEchec('Avancement non enregistré', error.message) }
  }, [tasks, saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  // ── Réorganisation des tâches par drag & drop (au sein d'un même lot) ──────────
  const handleReorderTask = useCallback(async (draggedTaskId, targetTaskId) => {
    if (!draggedTaskId || draggedTaskId === targetTaskId) return

    const dragged = tasks.find((t) => t.id === draggedTaskId)
    const target = tasks.find((t) => t.id === targetTaskId)
    if (!dragged || !target || dragged.lot_id !== target.lot_id) return

    const lotTasks = tasks
      .filter((t) => t.lot_id === dragged.lot_id && !estSousTache(t))
      .sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0))

    const dragIdx = lotTasks.findIndex((t) => t.id === draggedTaskId)
    const targetIdx = lotTasks.findIndex((t) => t.id === targetTaskId)
    if (dragIdx === -1 || targetIdx === -1) return

    saveSnapshot(takeSnapshot('Réorganisation des tâches'))

    const reordered = [...lotTasks]
    const [removed] = reordered.splice(dragIdx, 1)
    reordered.splice(targetIdx, 0, removed)

    // Réassigne l'ordre et renumérote les tâches ("01", "02", ...)
    const updates = reordered.map((t, i) => ({
      id: t.id,
      ordre: i,
      num_tache: String(i + 1).padStart(2, '0'),
    }))

    setTasks((prev) => prev.map((t) => {
      const u = updates.find((x) => x.id === t.id)
      return u ? { ...t, ...u } : t
    }))

    const results = await Promise.all(
      updates.map((u) =>
        supabase.from('planning').update({ ordre: u.ordre, num_tache: u.num_tache }).eq('id', u.id)
      )
    )
    const failed = results.find((r) => r.error)
    if (failed?.error) await signalerEchec('Réorganisation impossible', failed.error.message)
  }, [tasks, signalerEchec, saveSnapshot, takeSnapshot])

  // ── Jalons : roue, accroche, recalage ───────────────────────────────────────
  //
  // Déplacer, accrocher et détacher un jalon sont des actions du planning : une
  // étape d'historique chacune. Le créer, le renommer ou le supprimer reste
  // hors historique, comme dans sa fenêtre.
  const [jalonReglages, setJalonReglages] = useState(null)
  const peutAccrocher = ancrageDisponible(jalons)

  const handleJalonModif = useCallback(async (id, changes, label) => {
    saveSnapshot(takeSnapshot(label))
    setJalons((prev) => prev.map((j) => (j.id === id ? { ...j, ...changes } : j)))
    ecrituresEnCours.current++
    const { error } = await supabase.from('planning_jalons').update(changes).eq('id', id)
    ecrituresEnCours.current--
    if (error) { retirerDernier(); await signalerEchec('Échéance non enregistrée', error.message) }
  }, [saveSnapshot, takeSnapshot, retirerDernier, signalerEchec])

  const handleJalonAccroche = useCallback((id, cible, bord) => {
    const jalon = jalons.find((j) => j.id === id)
    if (!jalon) return
    const champs = champsAccroche(cible, bord)
    const date = dateAncre({ ...jalon, ...champs }, { tasks, segments, periodes })
    handleJalonModif(id, { ...champs, ...(date ? { date } : {}) }, `Accroche de l’échéance « ${jalon.label} »`)
  }, [jalons, tasks, segments, periodes, handleJalonModif])

  const handleJalonSupprime = useCallback(async (jalon) => {
    if (!window.confirm(`Supprimer l’échéance « ${jalon.label} » ?`)) return
    setJalons((prev) => prev.filter((j) => j.id !== jalon.id))
    const { error } = await supabase.from('planning_jalons').delete().eq('id', jalon.id)
    if (error) await signalerEchec('Suppression de l’échéance impossible', error.message)
  }, [signalerEchec])

  // Un jalon accroché suit sa barre, quelle que soit la façon dont elle a bougé
  // (glissement, fiche, liens, fermetures, Décaler, annulation) : on compare
  // après coup plutôt que de compléter chacun de ces chemins. Différé, et
  // suspendu pendant un glissement de segment, qui modifie l'état à chaque
  // image ; attend aussi que segments et fermetures soient chargés, sinon une
  // fin calculée sans fermeture partirait en base.
  useEffect(() => {
    if (isLoading || segmentsEnChargement || periodesEnChargement || gesteSegment) return
    const aRecaler = jalonsARecaler(jalons, { tasks, segments, periodes })
    if (aRecaler.length === 0) return
    const minuteur = setTimeout(async () => {
      const dates = new Map(aRecaler.map((r) => [r.id, r.date]))
      setJalons((prev) => prev.map((j) => (dates.has(j.id) ? { ...j, date: dates.get(j.id) } : j)))
      ecrituresEnCours.current++
      const resultats = await Promise.all(aRecaler.map((r) =>
        supabase.from('planning_jalons').update({ date: r.date }).eq('id', r.id)))
      ecrituresEnCours.current--
      const echec = resultats.find((r) => r.error)
      if (echec) setErreurEcriture(`Échéance accrochée non recalée : ${echec.error.message}`)
    }, 300)
    return () => clearTimeout(minuteur)
  }, [jalons, tasks, segments, periodes, isLoading, segmentsEnChargement, periodesEnChargement, gesteSegment])

  // ── Application d'un instantané ─────────────────────────────────────────────
  //
  // On écrit le strict nécessaire : les lignes modifiées, celles créées depuis
  // l'instantané (à supprimer) et celles supprimées depuis (à recréer avec leur
  // identifiant, pour que segments et dépendances continuent de les viser).
  const appliquerSnapshot = useCallback(async (depuis, vers) => {
    const diff = diffSnapshots(depuis, vers)
    if (diffEstVide(diff)) return true

    // Affichage immédiat, écriture ensuite — même principe que la propagation.
    setTasks(vers.tasks)
    replaceSegments(vers.segments)
    if (vers.dependances) replaceDependances(vers.dependances)
    if (diff.jalons.updates.length) {
      const changements = new Map(diff.jalons.updates.map((u) => [u.id, u.changes]))
      setJalons((prev) => prev.map((j) => (changements.has(j.id) ? { ...j, ...changements.get(j.id) } : j)))
    }
    ecrituresEnCours.current++

    // Les segments partent en premier : une tâche ne peut être supprimée tant
    // qu'un segment la référence, et un segment ne peut être recréé avant sa
    // tâche. L'ordre inverse est appliqué de chaque côté.
    const resultats = await Promise.all([
      ...diff.dependances.deletions.map((id) =>
        supabase.from('planning_dependances').delete().eq('id', id)),
      ...diff.segments.deletions.map((id) =>
        supabase.from('planning_segments').delete().eq('id', id)),
      ...diff.tasks.insertions.length
        ? [supabase.from('planning').insert(
            diff.tasks.insertions.map((t) => ({ ...t, affaire_id: t.affaire_id ?? affaireId })))]
        : [],
    ])

    const resultats2 = await Promise.all([
      ...diff.tasks.updates.map((u) =>
        supabase.from('planning').update(u.changes).eq('id', u.id)),
      ...diff.segments.updates.map((u) =>
        supabase.from('planning_segments').update(u.changes).eq('id', u.id)),
      ...diff.segments.insertions.length
        ? [supabase.from('planning_segments').insert(
            diff.segments.insertions.map((sg) => ({ ...sg, affaire_id: sg.affaire_id ?? affaireId })))]
        : [],
      ...diff.tasks.deletions.map((id) =>
        supabase.from('planning').delete().eq('id', id)),
      ...diff.dependances.updates.map((u) =>
        supabase.from('planning_dependances').update(u.changes).eq('id', u.id)),
      ...diff.jalons.updates.map((u) =>
        supabase.from('planning_jalons').update(u.changes).eq('id', u.id)),
    ])

    // Les liens en dernier : leurs tâches et segments doivent exister
    const resultats3 = diff.dependances.insertions.length
      ? [await supabase.from('planning_dependances').insert(
          diff.dependances.insertions.map((d) => ({ ...d, affaire_id: d.affaire_id ?? affaireId })))]
      : []
    ecrituresEnCours.current--

    const echec = [...resultats, ...resultats2, ...resultats3].find((r) => r?.error)
    if (echec?.error) {
      console.error('Historique : échec de persistance —', echec.error.message)
      setUndoError(echec.error.message)
      await rechargerTout()
      return false
    }
    return true
  }, [affaireId, replaceSegments, replaceDependances, rechargerTout])

  const handleUndo = useCallback(async () => {
    if (ecrituresEnCours.current > 0) return
    const courant = takeSnapshot()
    const precedent = undo(courant)
    if (!precedent) return
    await appliquerSnapshot(courant, precedent)
  }, [undo, takeSnapshot, appliquerSnapshot])

  const handleRedo = useCallback(async () => {
    if (ecrituresEnCours.current > 0) return
    const courant = takeSnapshot()
    const suivant = redo(courant)
    if (!suivant) return
    await appliquerSnapshot(courant, suivant)
  }, [redo, takeSnapshot, appliquerSnapshot])

  // ── Raccourcis clavier ──────────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e) => {
      // Ni pendant une saisie, ni quand une modale est ouverte : le geste y a
      // un autre sens (annuler la frappe, pas la dernière action du planning).
      const tag = document.activeElement?.tagName
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      if (document.activeElement?.isContentEditable) return
      if (e.key.toLowerCase() !== 'z' && e.key.toLowerCase() !== 'y') return
      if (!e.ctrlKey && !e.metaKey) return

      const versLeFutur = (e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y'
      e.preventDefault()
      if (versLeFutur) { if (canRedo) handleRedo() }
      else if (canUndo) handleUndo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canUndo, canRedo, handleUndo, handleRedo])

  // ── Lots save (couleurs uniquement) ──────────────────────────────────────────
  const handleSaveLots = async (colorDrafts) => {
    const resultats = await Promise.all(
      colorDrafts.map((d) =>
        supabase.from('lots').update({ couleur: d.couleur }).eq('id', d.id)
      )
    )
    await fetchAllData()
    // Levée pour que la modale reste ouverte et affiche l'échec
    const echec = resultats.find((r) => r.error)
    if (echec) throw new Error(echec.error.message)
  }

  // ── Export Excel ──────────────────────────────────────────────────────────────
  // Depuis la barre d'outils : le planning tel qu'affiché. Depuis la modale
  // d'export : période, vue, couleurs et groupement choisis dans la modale.
  const handleExportExcel = (options = {}) => {
    exporterPlanningChantierExcel({
      tasks: exportDetail?.taches ?? tachesGeneral, lots, zones, segments, jalons, periodes, affaire,
      viewMode, colorMode, groupMode, resume: vueResume && !exportDetail,
      lignes: exportDetail?.lignes ?? null,
      density: densityFromRowHeight(rowHeight),
      ...(options?.nativeEvent ? {} : options),
    })
  }

  // ── Zoom (panneau d'options) — un seul contrôle +/- dont l'effet dépend de la
  // vue active : dayWidth en vue jour, zoomLevel en vue semaine/mois ────────────
  const handleZoomOut = () => {
    if (viewMode === 'day') setDayWidth((w) => Math.max(DAY_WIDTH_MIN, w - 2))
    else setZoomLevel((z) => Math.max(ZOOM_LEVEL_MIN, Math.round((z - 0.1) * 100) / 100))
  }
  const handleZoomIn = () => {
    if (viewMode === 'day') setDayWidth((w) => Math.min(DAY_WIDTH_MAX, w + 2))
    else setZoomLevel((z) => Math.min(ZOOM_LEVEL_MAX, Math.round((z + 0.1) * 100) / 100))
  }
  const handleResetZoom = () => {
    if (viewMode === 'day') setDayWidth(DEFAULT_DAY_WIDTH)
    else setZoomLevel(1)
  }
  const handleZoomSeek = (ratio) => {
    const clamped = Math.max(0, Math.min(1, ratio))
    if (viewMode === 'day') {
      setDayWidth(Math.round(DAY_WIDTH_MIN + clamped * (DAY_WIDTH_MAX - DAY_WIDTH_MIN)))
    } else {
      setZoomLevel(Math.round((ZOOM_LEVEL_MIN + clamped * (ZOOM_LEVEL_MAX - ZOOM_LEVEL_MIN)) * 100) / 100)
    }
  }

  // ── Ouverture/fermeture de la modale tâche — préserve le scroll horizontal ─────
  const handleOpenTaskModal = useCallback((task, mode, defaultDebutOverride) => {
    if (timelineRef.current) savedScrollRef.current = timelineRef.current.scrollLeft
    setEditingTask(task)
    setTaskModalMode(mode)
    if (defaultDebutOverride !== undefined) setNewTaskDebut(defaultDebutOverride)
    setShowTaskModal(true)
  }, [])

  const handleCloseTaskModal = useCallback(() => {
    setShowTaskModal(false)
    setEditingTask(null)
    setCreateDefaults(null)
    requestAnimationFrame(() => {
      if (timelineRef.current) timelineRef.current.scrollLeft = savedScrollRef.current
    })
  }, [])

  // « Sous-tâche » de la roue : la fiche s'ouvre préremplie (la première
  // reprend toute la tâche, avec son avancement ; les suivantes viennent après
  // la dernière). La vue Détail s'ouvre pour qu'on la voie arriver.
  const handleAjoutSousTache = useCallback((mere) => {
    const enfants = enfantsParMere(tasks).get(mere.id) ?? []
    const place = sousTacheParDefaut(mere, enfants, periodes)
    setCreateDefaults({
      ...place,
      parent_id: mere.id, lot_id: mere.lot_id ?? null, zone_id: mere.zone_id ?? null,
      num_tache: `${mere.num_tache ?? ''}.${enfants.length + 1}`,
      avancement: enfants.length === 0 ? (mere.avancement ?? 0) : 0,
    })
    handleOpenTaskModal(null, 'create', place.debut)
    if (!detail) {
      ouvrirDetail(groupMode === 'zone' && mere.zone_id
        ? { type: 'zone', id: mere.zone_id }
        : { type: 'lot', id: mere.lot_id ?? null })
    }
  }, [tasks, periodes, detail, groupMode, ouvrirDetail, handleOpenTaskModal])

  // Appelé par GanttTimeline une fois le geste de dessin terminé (mouseup) —
  // ouvre la modale de création pré-remplie ; drawMode reste actif pour
  // enchaîner plusieurs créations.
  const handleDrawCreate = useCallback((payload) => {
    setCreateDefaults(payload)
    handleOpenTaskModal(null, 'create', payload.debut)
  }, [handleOpenTaskModal])

  // ── Render ────────────────────────────────────────────────────────────────────

  // Recherche du bandeau : les fenêtres de la barre d'outils et du panneau
  // d'affichage (couleurs des lots, zones)
  useOuvertureRecherche({
    'nouvelle-tache': () => {
      if (lectureSeule) return
      setCreateDefaults(null)
      handleOpenTaskModal(null, 'create', formatDateISO(getNextAvailableDate(tasks)))
    },
    'periodes': () => { if (!lectureSeule) setShowPeriodesModal(true) },
    'echeances': () => { if (!lectureSeule) setShowJalonsModal(true) },
    'decaler': () => { if (!lectureSeule && tasks.length > 0) setShowDecalage(true) },
    'import-planning': () => { if (!lectureSeule) ouvrirImport() },
    'export-pdf': () => setShowExportModal(true),
    'affichage': () => setShowOptionsPanel(true),
    'couleurs-lots': () => { if (!lectureSeule) setShowLotsModal(true) },
    'zones': () => { if (!lectureSeule) setShowZonesModal(true) },
  }, { pret: !isLoading })
  if (isLoading) {
    return (
      <div style={{
        display: 'flex', height: 'calc(100vh - 52px)',
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: '#FAFAF9',
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{
            width: 32, height: 32, borderRadius: '50%',
            border: '2px solid #E8602C', borderTopColor: 'transparent',
            animation: 'spin 0.7s linear infinite',
          }} />
          <span style={{ fontSize: 13, color: '#9C9591' }}>Chargement du planning…</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{
        display: 'flex', height: 'calc(100vh - 52px)',
        alignItems: 'center', justifyContent: 'center',
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, maxWidth: 360, textAlign: 'center' }}>
          <p style={{ fontWeight: 500, color: '#B8412C' }}>Erreur de chargement</p>
          <p style={{ fontSize: 13, color: '#9C9591' }}>{error}</p>
          <button onClick={fetchAllData} style={{ fontSize: 13, color: '#E8602C', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>
            Réessayer
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      height: 'calc(100vh - 52px)', overflow: 'hidden',
      backgroundColor: '#FAFAF9',
    }}>
      <div data-print="hidden">
        {erreurEcriture && (
          <div style={{
            padding: '6px 12px', fontSize: 12, color: '#B8412C',
            background: 'rgba(184,65,44,0.08)', borderBottom: '0.5px solid rgba(184,65,44,0.2)',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span>{erreurEcriture}. Le planning a été rechargé.</span>
            <button
              onClick={() => setErreurEcriture(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', textDecoration: 'underline' }}
            >
              Fermer
            </button>
          </div>
        )}
        {undoError && (
          <div style={{
            padding: '6px 12px', fontSize: 12, color: '#B8412C',
            background: 'rgba(184,65,44,0.08)', borderBottom: '0.5px solid rgba(184,65,44,0.2)',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span>Annulation impossible — {undoError}. Le planning a été rechargé.</span>
            <button
              onClick={() => setUndoError(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', textDecoration: 'underline' }}
            >
              Fermer
            </button>
          </div>
        )}
        <GanttToolbar
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          labelUndo={historique.labelUndo}
          labelRedo={historique.labelRedo}
          onAddTask={() => {
            // Les valeurs d'un dessin précédent ne doivent pas préremplir la création
            setCreateDefaults(null)
            handleOpenTaskModal(null, 'create', formatDateISO(getNextAvailableDate(tasks)))
          }}
          onOpenPeriodesBloquees={() => setShowPeriodesModal(true)}
          periodes={periodes}
          onExportPdf={() => setShowExportModal(true)}
          onExportExcel={handleExportExcel}
          onToggleConnections={() => setShowConnections((v) => !v)}
          showConnections={showConnections}
          onOpenJalons={() => setShowJalonsModal(true)}
          onOpenDecalage={tasks.length > 0 ? () => setShowDecalage(true) : undefined}
          onOpenImport={ouvrirImport}
          drawMode={drawMode}
          onSetDrawMode={setDrawMode}
          showOptionsPanel={showOptionsPanel}
          onToggleOptionsPanel={() => setShowOptionsPanel((v) => !v)}
          lectureSeule={lectureSeule}
        />
        {detail && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '6px 12px',
            background: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)', fontSize: 12,
          }}>
            <button
              type="button"
              onClick={() => ouvrirDetail(null)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', minHeight: 0,
                fontSize: 12, cursor: 'pointer', background: 'transparent', color: '#1F1B17',
                border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2,
              }}
            >
              <ArrowLeft size={14} />
              Planning général
            </button>
            <ListTree size={15} style={{ color: 'var(--affaire-accent, #E8602C)', flexShrink: 0 }} />
            <span style={{ fontWeight: 600, color: '#1F1B17', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Détail · {rows?.[0]?.displayName ?? ''}
            </span>
            {!lectureSeule && (
              <span style={{ color: '#9C9591', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Touchez une barre puis « Sous-tâche » pour la découper. Les tâches détaillées suivent leurs sous-tâches.
              </span>
            )}
          </div>
        )}
      </div>

      {/* Lecture seule : ni geste sur les barres, ni saisie dans la liste */}
      <ZoneConsultation actif={lectureSeule}>
      <div id="gantt-print-root" style={{ display: 'flex', flex: 1, overflow: 'hidden', position: 'relative' }}>
        <div
          ref={sidebarRef}
          onScroll={(e) => syncScroll('sidebar', e.target.scrollTop)}
          style={{
            width: 320, flexShrink: 0, overflowY: 'auto', overflowX: 'hidden',
            borderRight: '0.5px solid rgba(0,0,0,0.08)', backgroundColor: 'white',
            scrollbarWidth: 'none',
          }}
        >
          <GanttSidebar
            tasks={tachesVue}
            meres={meres}
            enDetail={detail != null}
            onDetailler={sousTachesDisponibles ? ouvrirDetail : null}
            lots={lots}
            rows={rows}
            rowHeight={rowHeight}
            headerHeight={HEADER_HEIGHT}
            onEdit={(t) => handleOpenTaskModal(t, 'edit')}
            onAvancementChange={handleAvancementChange}
            onReorderTask={handleReorderTask}
            zones={zones}
            colorMode={colorMode}
            dragOverTaskId={dragOverTaskId}
            onDragOverTaskChange={setDragOverTaskId}
            tacheSelectionneeId={tacheSelectionneeId}
            resume={lignesResume}
          />
          <div style={{ height: margeDefilement }} />
        </div>

        <div
          ref={timelineRef}
          onScroll={(e) => syncScroll('timeline', e.target.scrollTop)}
          onMouseDown={handleTimelineMouseDown}
          style={{
            flex: 1, overflow: 'auto',
            // Défilement à un doigt ; le zoom à deux doigts est celui du planning
            touchAction: 'pan-x pan-y',
            cursor: drawMode ? 'crosshair' : isPanning ? 'grabbing' : 'default',
            userSelect: isPanning ? 'none' : 'auto',
          }}
        >
          <GanttTimeline
            tasks={tachesVue}
            meres={meres}
            sousTachesDisponibles={sousTachesDisponibles}
            onTaskAddSousTache={handleAjoutSousTache}
            lots={lots}
            rows={rows}
            scrollRef={timelineRef}
            dayWidth={dayWidth}
            drawMode={drawMode && !lignesResume}
            onDrawCreate={handleDrawCreate}
            rowHeight={rowHeight}
            showConnections={showConnections && !lignesResume}
            resume={lignesResume}
            ligneAvancement={ligneAvancement && !lignesResume}
            jalons={jalonsAffiches}
            peutAccrocher={peutAccrocher}
            onJalonModif={handleJalonModif}
            onJalonAccroche={handleJalonAccroche}
            onJalonDetache={(j) => handleJalonModif(j.id, CHAMPS_DETACHE, `Détachement de l’échéance « ${j.label} »`)}
            onJalonSupprime={handleJalonSupprime}
            onJalonReglages={(j) => { setJalonReglages(j.id); setShowJalonsModal(true) }}
            onAccrochageIndisponible={() => setErreurEcriture(
              'Accrocher une échéance demande la mise à jour 053 de la base (Supabase → SQL Editor).')}
            onTaskClick={(t) => handleOpenTaskModal(t, 'edit')}
            onTaskUpdate={handleTaskUpdate}
            onTaskDuplicate={handleDuplicateTask}
            onTaskAddSegment={(t) => handleSegmentAjout(t.id, segmentParDefautTache(t, getSegmentsForTache(t.id), periodes))}
            onSegmentDelete={(seg) => handleSegmentSuppression(seg.id)}
            onTaskDelete={setDeletingTask}
            onSelectionChange={setTacheSelectionneeId}
            onDependencyCreate={handleDependencyCreate}
            onDependencyDelete={handleDependencyDelete}
            zones={zones}
            colorMode={colorMode}
            viewMode={viewMode}
            zoomLevel={zoomLevel}
            getSegmentsForTache={getSegmentsForTache}
            segments={segments}
            updateSegmentLocal={updateSegmentLocal}
            onSegmentCommit={handleSegmentCommit}
            onSegmentDragBegin={handleSegmentDragBegin}
            onSegmentDragCancel={handleSegmentDragCancel}
            dependances={dependances}
            onSegmentDependencyCreate={handleLienEtenduCreate}
            onSegmentDependencyDelete={handleLienEtenduDelete}
            periodes={periodes}
            dragOverTaskId={dragOverTaskId}
          />
        </div>

        {/* Indicateur de zoom molette — apparaît brièvement puis disparaît */}
        {showZoomToast && (
          <div style={{
            position: 'absolute', top: 16, right: 16,
            background: 'rgba(31,27,23,0.85)', color: 'white',
            padding: '6px 12px', fontSize: 13,
            fontFamily: "'JetBrains Mono', monospace", fontWeight: 500,
            pointerEvents: 'none', zIndex: 50,
            transition: 'opacity 0.3s',
          }}>
            {viewMode === 'day' ? `${Math.round(dayWidth)} px/j` : `${Math.round(zoomLevel * 100)}%`}
          </div>
        )}

        {/* Panneau latéral d'options — glisse depuis la droite par-dessus la
            timeline (le conteneur #gantt-print-root est déjà position: relative).
            Affichage seulement : il reste actif en lecture seule. */}
        <div data-consultation="libre" style={{
          position: 'absolute', top: 0, right: 0, bottom: 0, width: 280,
          backgroundColor: 'white',
          borderLeft: '0.5px solid #E9E2D6',
          boxShadow: '-4px 0 16px rgba(0,0,0,0.08)',
          zIndex: 60,
          transform: showOptionsPanel ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.25s ease',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}>
          {/* En-tête du panneau */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '12px 16px', borderBottom: '0.5px solid #E9E2D6', flexShrink: 0,
          }}>
            <span style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17' }}>
              Options d'affichage
            </span>
            <button
              onClick={() => setShowOptionsPanel(false)}
              style={{
                width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9C9591',
              }}
            >
              <X size={14} />
            </button>
          </div>

          {/* Contenu scrollable */}
          <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>

            {/* ── Détail ou résumé ── */}
            <div style={{ marginBottom: 24 }}>
              <p style={{
                fontSize: 10, fontWeight: 500, color: '#9C9591',
                textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
              }}>
                Vue
              </p>
              <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden' }}>
                {[
                  { value: false, label: 'Détail' },
                  { value: true, label: 'Résumé' },
                ].map((opt, idx) => (
                  <button
                    key={opt.label}
                    onClick={() => setVueResume(opt.value)}
                    style={{
                      flex: 1, padding: '7px 0', fontSize: 12, border: 'none',
                      borderRight: idx === 0 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                      background: vueResume === opt.value ? '#1F1B17' : 'transparent',
                      color: vueResume === opt.value ? 'white' : '#5E5854',
                      cursor: 'pointer', fontWeight: vueResume === opt.value ? 500 : 400,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, lineHeight: 1.4 }}>
                {vueResume
                  ? `Une barre par ${groupMode === 'zone' && zones.length > 0 ? 'zone' : 'lot'}, sur ses périodes d’activité. Consultation seule : repassez en Détail pour modifier.`
                  : 'Toutes les tâches, modifiables.'}
              </p>
            </div>

            {/* ── Ligne d'avancement ── */}
            <div style={{ marginBottom: 24 }}>
              <label style={{
                display: 'flex', alignItems: 'center', gap: 10, fontSize: 12,
                color: vueResume ? '#C9C4C0' : '#1F1B17',
                cursor: vueResume ? 'default' : 'pointer',
              }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ligneAvancement}
                  disabled={vueResume}
                  onClick={() => setLigneAvancement((v) => !v)}
                  style={{
                    width: 34, height: 20, borderRadius: 10, border: 'none', padding: 2,
                    flexShrink: 0, position: 'relative',
                    background: ligneAvancement && !vueResume ? COULEUR_LIGNE_AVANCEMENT : '#D6D0CA',
                    cursor: vueResume ? 'default' : 'pointer', transition: 'background 0.15s',
                  }}
                >
                  <span style={{
                    display: 'block', width: 16, height: 16, borderRadius: '50%', background: 'white',
                    transform: ligneAvancement && !vueResume ? 'translateX(14px)' : 'none',
                    transition: 'transform 0.15s', boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                  }} />
                </button>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
                    <polyline points="4,0 4,3 14,6 4,9 4,12" fill="none" stroke={vueResume ? '#C9C4C0' : COULEUR_LIGNE_AVANCEMENT} strokeWidth="2" strokeDasharray="3 2" />
                  </svg>
                  Ligne d’avancement
                </span>
              </label>
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, lineHeight: 1.4 }}>
                {vueResume
                  ? 'Seulement en vue Détail : elle pointe l’avancement de chaque tâche.'
                  : 'Part de la date du jour et pointe l’avancement réel de chaque tâche : à gauche en retard, à droite en avance.'}
              </p>
            </div>

            {/* ── Hauteur des lignes ── */}
            <div style={{ marginBottom: 24 }}>
              <p style={{
                fontSize: 10, fontWeight: 500, color: '#9C9591',
                textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
              }}>
                Hauteur des lignes
              </p>
              <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden' }}>
                {ROW_HEIGHT_OPTIONS.map((opt, idx) => (
                  <button
                    key={opt.value}
                    onClick={() => setRowHeight(opt.value)}
                    style={{
                      flex: 1, padding: '7px 0', fontSize: 11, border: 'none',
                      borderRight: idx < ROW_HEIGHT_OPTIONS.length - 1 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                      background: rowHeight === opt.value ? '#1F1B17' : 'transparent',
                      color: rowHeight === opt.value ? 'white' : '#5E5854',
                      cursor: 'pointer',
                      fontWeight: rowHeight === opt.value ? 500 : 400,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ height: '0.5px', background: '#E9E2D6', marginBottom: 24 }} />

            {/* ── Granularité ── */}
            <div style={{ marginBottom: 24 }}>
              <p style={{
                fontSize: 10, fontWeight: 500, color: '#9C9591',
                textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
              }}>
                Granularité
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                <Calendar size={13} color="#9C9591" strokeWidth={1.25} />
                <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden', flex: 1 }}>
                  {[
                    { value: 'day', label: 'Jours' },
                    { value: 'week', label: 'Semaines' },
                    { value: 'month', label: 'Mois' },
                  ].map((opt, idx) => (
                    <button
                      key={opt.value}
                      onClick={() => setViewMode(opt.value)}
                      style={{
                        flex: 1, padding: '7px 0', fontSize: 12,
                        border: 'none',
                        borderRight: idx < 2 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                        background: viewMode === opt.value ? '#E8602C' : 'transparent',
                        color: viewMode === opt.value ? 'white' : '#5E5854',
                        cursor: 'pointer',
                        fontWeight: viewMode === opt.value ? 500 : 400,
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Zoom */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  onClick={handleZoomOut}
                  style={{
                    width: 28, height: 28, border: '0.5px solid rgba(0,0,0,0.15)',
                    background: 'transparent', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}
                >
                  <ZoomOut size={13} />
                </button>

                <div
                  style={{ flex: 1, height: 4, background: '#E9E2D6', borderRadius: 2, position: 'relative', cursor: 'pointer' }}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect()
                    handleZoomSeek((e.clientX - rect.left) / rect.width)
                  }}
                >
                  <div style={{
                    position: 'absolute',
                    left: viewMode === 'day'
                      ? `${(dayWidth - DAY_WIDTH_MIN) / (DAY_WIDTH_MAX - DAY_WIDTH_MIN) * 100}%`
                      : `${(zoomLevel - ZOOM_LEVEL_MIN) / (ZOOM_LEVEL_MAX - ZOOM_LEVEL_MIN) * 100}%`,
                    top: '50%', transform: 'translate(-50%, -50%)',
                    width: 14, height: 14, borderRadius: '50%',
                    background: '#E8602C', border: '2px solid white',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }} />
                </div>

                <button
                  onClick={handleZoomIn}
                  style={{
                    width: 28, height: 28, border: '0.5px solid rgba(0,0,0,0.15)',
                    background: 'transparent', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}
                >
                  <ZoomIn size={13} />
                </button>

                <span
                  onDoubleClick={handleResetZoom}
                  title="Double-clic pour réinitialiser"
                  style={{
                    fontSize: 10, color: '#9C9591', minWidth: 32, textAlign: 'center',
                    cursor: 'pointer', fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  {viewMode === 'day' ? `${Math.round(dayWidth)}px` : `${Math.round(zoomLevel * 100)}%`}
                </span>
              </div>
            </div>

            <div style={{ height: '0.5px', background: '#E9E2D6', marginBottom: 24 }} />

            {/* ── Couleurs des barres ── */}
            <div style={{ marginBottom: 24 }}>
              <p style={{
                fontSize: 10, fontWeight: 500, color: '#9C9591',
                textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
              }}>
                Couleurs des barres
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <Eye size={14} color="#9C9591" strokeWidth={1.25} />
                <span style={{
                  fontSize: 12,
                  color: colorMode === 'lot' ? '#1F1B17' : '#9C9591',
                  fontWeight: colorMode === 'lot' ? 500 : 400,
                }}>
                  Par lot
                </span>

                <div
                  onClick={() => setColorMode(colorMode === 'lot' ? 'zone' : 'lot')}
                  style={{
                    width: 40, height: 22, borderRadius: 11,
                    background: colorMode === 'zone' ? '#E8602C' : '#C9C4C0',
                    position: 'relative', cursor: 'pointer',
                    transition: 'background 0.2s', flexShrink: 0,
                  }}
                >
                  <div style={{
                    position: 'absolute', top: 3, left: colorMode === 'zone' ? 21 : 3,
                    width: 16, height: 16, borderRadius: '50%', background: 'white',
                    transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }} />
                </div>

                <span style={{
                  fontSize: 12,
                  color: colorMode === 'zone' ? '#E8602C' : '#9C9591',
                  fontWeight: colorMode === 'zone' ? 500 : 400,
                }}>
                  Par zone
                </span>
              </div>

              {colorMode === 'lot' && (
                <button
                  onClick={() => { setShowLotsModal(true); setShowOptionsPanel(false) }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, width: '100%',
                    padding: '8px 12px', fontSize: 12,
                    border: '0.5px solid rgba(0,0,0,0.12)',
                    background: '#FAFAF9', cursor: 'pointer', color: '#5E5854',
                  }}
                >
                  <Palette size={13} strokeWidth={1.25} />
                  Gérer les couleurs des lots
                </button>
              )}
              {colorMode === 'zone' && (
                <button
                  onClick={() => { setShowZonesModal(true); setShowOptionsPanel(false) }}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, width: '100%',
                    padding: '8px 12px', fontSize: 12,
                    border: '0.5px solid rgba(0,0,0,0.12)',
                    background: '#FAFAF9', cursor: 'pointer', color: '#5E5854',
                  }}
                >
                  <Palette size={13} strokeWidth={1.25} />
                  Gérer les zones
                </button>
              )}
            </div>

            {zones.length > 0 && (
              <>
                <div style={{ height: '0.5px', background: '#E9E2D6', marginBottom: 24 }} />

                {/* ── Groupement des tâches ── */}
                <div style={{ marginBottom: 24 }}>
                  <p style={{
                    fontSize: 10, fontWeight: 500, color: '#9C9591',
                    textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
                  }}>
                    Groupement des tâches
                  </p>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Layers size={13} color="#9C9591" strokeWidth={1.25} />
                    <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden', flex: 1 }}>
                      {[
                        { value: 'lot', label: 'Par lot' },
                        { value: 'zone', label: 'Par zone' },
                      ].map((opt, idx) => (
                        <button
                          key={opt.value}
                          onClick={() => setGroupMode(opt.value)}
                          style={{
                            flex: 1, padding: '7px 0', fontSize: 12,
                            border: 'none',
                            borderRight: idx === 0 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                            background: groupMode === opt.value ? '#1F1B17' : 'transparent',
                            color: groupMode === opt.value ? 'white' : '#5E5854',
                            cursor: 'pointer',
                            fontWeight: groupMode === opt.value ? 500 : 400,
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      </ZoneConsultation>

      <div data-print="hidden" style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16,
        padding: '8px 16px', backgroundColor: 'white',
        borderTop: '0.5px solid rgba(0,0,0,0.08)', flexShrink: 0,
      }}>
        {colorMode === 'lot'
          ? lots.map((lot) => (
              <div key={lot.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#5E5854' }}>
                <div style={{ width: 16, height: 10, background: lot.couleur }} />
                {lot.num_lot} – {lot.nom}
              </div>
            ))
          : [
              ...zones.map((zone) => (
                <div key={zone.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#5E5854' }}>
                  <div style={{ width: 16, height: 10, background: zone.couleur }} />
                  {zone.nom}
                </div>
              )),
              <div key="no-zone" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#9C9591' }}>
                <div style={{ width: 16, height: 10, background: '#C9C4C0' }} />
                Sans zone
              </div>,
            ]}
      </div>

      <TacheEditModal
        open={showTaskModal}
        onClose={handleCloseTaskModal}
        // Relue dans `tasks` : la modale n'est pas bloquante, la tâche peut
        // bouger (glissement, propagation) pendant qu'elle est ouverte.
        task={editingTask ? (tasks.find((t) => t.id === editingTask.id) ?? editingTask) : null}
        tasks={tasks}
        dependances={dependances}
        lots={lots}
        onSave={handleSaveTask}
        onRequestDelete={(t) => setDeletingTask(t)}
        mode={taskModalMode}
        zones={zones}
        colorMode={colorMode}
        defaultDebut={newTaskDebut}
        lastUsedLotId={lastUsedLotId}
        createDefaults={createDefaults}
        getSegmentsForTache={getSegmentsForTache}
        addSegment={handleSegmentAjout}
        updateSegment={handleSegmentModif}
        deleteSegment={handleSegmentSuppression}
        periodes={periodes}
      />

      <ZonesModal
        open={showZonesModal}
        onClose={() => setShowZonesModal(false)}
        zones={zones}
        createZone={createZone}
        updateZone={updateZone}
        reorderZones={reorderZones}
        deleteZone={handleZoneSuppression}
      />

      <LotsColorModal
        open={showLotsModal}
        onClose={() => setShowLotsModal(false)}
        lots={lots}
        onSave={handleSaveLots}
      />

      <ExportPdfModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        resume={vueResume}
        ligneAvancement={ligneAvancement}
        lots={lots}
        tasks={exportDetail?.taches ?? tachesGeneral}
        detail={exportDetail}
        jalons={jalons}
        affaire={affaire}
        zones={zones}
        colorMode={colorMode}
        viewMode={viewMode}
        groupMode={groupMode}
        rowHeight={rowHeight}
        onExportExcel={handleExportExcel}
        segments={segments}
        dependances={dependances}
        periodes={periodes}
      />

      {showDecalage && (
        <DecalagePlanningModal
          tasks={tasks} segments={segments} jalons={jalons.filter((j) => !notion.verrouilles.has(j.id))} dependances={dependances}
          periodes={periodes} affaire={affaire}
          onValider={handleDecalage}
          onAnnuler={() => setShowDecalage(false)}
        />
      )}

      {showImport && (
        <ImportPlanningModal
          moteur={moteurImport}
          affaires={sourcesImport?.affaires ?? []}
          onValider={handleImport}
          onAnnuler={() => setShowImport(false)}
        />
      )}

      <JalonModal
        open={showJalonsModal}
        onClose={() => { setShowJalonsModal(false); setJalonReglages(null) }}
        jalons={jalons}
        verrouilles={notion.verrouilles}
        affaireId={affaireId}
        onRefetch={fetchAllData}
        jalonInitialId={jalonReglages}
      />

      <PeriodesBloqueesModal
        open={showPeriodesModal}
        onClose={() => setShowPeriodesModal(false)}
        periodes={periodes}
        addPeriode={handlePeriodeAjout}
        updatePeriode={handlePeriodeModif}
        deletePeriode={handlePeriodeSuppression}
      />

      {/* Modale confirmation suppression tâche */}
      {deletingTask && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)',
          zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            backgroundColor: 'white', borderRadius: 0, padding: '28px 32px',
            maxWidth: 420, width: '100%', border: '0.5px solid rgba(0,0,0,0.08)',
            boxShadow: '0 8px 40px rgba(0,0,0,0.12)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div style={{
                width: 36, height: 36, borderRadius: 2, backgroundColor: '#FEF2F2',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <Trash2 size={18} style={{ color: '#B8412C' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>
                Supprimer la tâche
              </span>
            </div>
            <p style={{ fontSize: 13, color: '#5E5854', lineHeight: 1.6, marginBottom: 20 }}>
              La tâche{' '}
              <strong style={{ color: '#1F1B17' }}>
                {deletingTask.num_tache} – {deletingTask.nom}
              </strong>
              {' '}va être supprimée. Cette action est irréversible. Les segments et dépendances
              associés seront aussi supprimés.
              {meres.has(deletingTask.id) && (() => {
                const n = tasks.filter((t) => t.parent_id === deletingTask.id).length
                return <> <strong style={{ color: '#B8412C' }}>Ses {n} sous-tâche{n > 1 ? 's' : ''} aussi.</strong></>
              })()}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDeletingTask(null)}
                style={{
                  padding: '8px 16px', borderRadius: 2, fontSize: 13, cursor: 'pointer',
                  border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'transparent', color: '#374151',
                }}>
                Annuler
              </button>
              <button
                onClick={handleConfirmDeleteTask}
                style={{
                  padding: '8px 16px', borderRadius: 2, fontSize: 13, fontWeight: 500,
                  border: 'none', backgroundColor: '#B8412C', color: 'white', cursor: 'pointer',
                }}>
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
