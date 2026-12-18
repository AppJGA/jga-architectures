import { usePincementZoom } from '../../../shared/planning/usePincementZoom'
import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { segmentParDefautPhase } from './segmentParDefaut'
import { X, ZoomIn, ZoomOut, Trash2 } from 'lucide-react'
import { supabase } from '../../../core/supabase/client'
import {
  calculerModificationPhase, recalerPhasesDependantes, creeraitUnCycle, finEffectivePhase,
  addWeeks, weeksBetween, getCurrentWeek,
  getNextAvailableSemaine, TYPE_COLORS, adminGradient, densityFromRowHeight,
} from './types'
import { computeCriticalPath } from './computeCriticalPath'
import { usePlanningEtude } from '../../../shared/hooks/usePlanningEtude'
import { usePlanningEtudeSegments } from '../../../shared/hooks/usePlanningEtudeSegments'
import { useUndoRedo } from '../../../shared/hooks/useUndoRedo'
import { diffSnapshotsEtude, diffEstVide, estPhasePersistee, clePhase, COLONNES_PHASE } from './snapshotDiffEtude'
import { rapprocherPhasesNotion } from './rapprochementNotion'
import { jalonsARecalerEtude, semaineAncre, champsAccrocheEtude, CHAMPS_DETACHE_ETUDE } from './jalonsAncresEtude'
import { ancrageDisponible } from '../../../shared/planning/ancrage'
import { usePeriodesBloquees } from '../../../shared/hooks/usePeriodesBloquees'
import { useNotionSync } from '../../../shared/hooks/useNotionSync'
import { GanttEtudeToolbar } from './GanttEtudeToolbar'
import { GanttEtudeSidebar } from './GanttEtudeSidebar'
import { GanttEtudeTimeline } from './GanttEtudeTimeline'
import { PhaseEtudeModal } from './PhaseEtudeModal'
import { JalonEtudeModal } from './JalonEtudeModal'
import { ImportPlanningModal } from '../../../shared/planning/ImportPlanningModal'
import { listerAffairesSources } from '../../../shared/planning/sourcesImport'
import { preparerImportEtude, debutEtude, dateDeSemaine, semaineDeDate } from './importPlanningEtude'
import { chargerPlanningEtudeSource, ecrireImportEtude } from './importEcritureEtude'
import { ExportEtudeModal } from './ExportEtudeModal'
import { PeriodesBloqueesModal } from '../../chantier/planning/PeriodesBloqueesModal'
import { exportPlanningEtudeExcel } from './exportPlanningEtudeExcel'
import { Toast } from '../../../shared/components/Toast'
import { ZoneConsultation } from '../../../shared/components/ZoneConsultation'
import { useEcheancesNotion } from '../../../shared/notion/useEcheancesNotion'
import { useOuvertureRecherche } from '../../../shared/recherche/useOuvertureRecherche'

// Densité des lignes du planning
const ROW_HEIGHT_OPTIONS = [
  { label: 'Compact', value: 24 },
  { label: 'Normal', value: 36 },
  { label: 'Confort', value: 48 },
]
const ROW_HEIGHT_DEFAUT = 36

// Bornes de zoom (largeur d'une colonne semaine, en px)
const SEM_WIDTH_MIN = 4
const SEM_WIDTH_MAX = 120
const SEM_WIDTH_DEFAUT = 40

export function GanttEtude({ affaireId, affaireNumero = '', affaireTitre = '', affaire = {}, lectureSeule = false }) {
  const { phases: hookPhases, jalons, setJalons, loading, error, addPhase, deletePhase, refetch } = usePlanningEtude(affaireId)

  // ── Segments (une phase peut réapparaître à d'autres périodes) ────────────────
  const {
    segments, addSegment, updateSegment, updateSegmentLocal, deleteSegment, getSegmentsForPhase,
    replaceSegments, refetch: refetchSegments, loading: segmentsEnChargement,
  } = usePlanningEtudeSegments(affaireId)

  // ── Périodes (congés, fermetures…) — mêmes hook et modale que le chantier ─────
  const { periodes, addPeriode, updatePeriode, deletePeriode, loading: periodesEnChargement } = usePeriodesBloquees(affaireId)

  // ── Notion sync ───────────────────────────────────────────────────────────────
  const notionSync     = useNotionSync(affaireId)
  const notionIdMapRef = useRef(new Map())   // supabase phase.id → notion page id
  const [notionToast, setNotionToast] = useState(false)

  // ── Local optimistic state (fusionne Supabase + Notion) ───────────────────────
  const [phases, setPhases] = useState([])
  // Message du bandeau d'erreur : écriture refusée par la base, planning rechargé
  const [erreurBandeau, setErreurBandeau] = useState(null)

  // ── Historique annuler / rétablir ───────────────────────────────────────────
  const historique = useUndoRedo(20)
  const {
    saveSnapshot, beginPending, commitPending, retirerDernier,
    undo, redo, reset: resetHistorique, canUndo, canRedo,
  } = historique

  // Les phases venues de Notion n'ont pas d'identifiant en base : elles sont
  // écartées de l'instantané, sinon l'annulation tenterait de les insérer.
  // Les jalons y entrent pour leur semaine et leur ancre : déplacer, accrocher
  // ou détacher un jalon s'annule comme le reste.
  const takeSnapshot = useCallback((label = '') => ({
    phases: phases.filter(estPhasePersistee).map((p) => ({ ...p })),
    segments: segments.map((sg) => ({ ...sg })),
    jalons: jalons.map((j) => ({ ...j })),
    label,
  }), [phases, segments, jalons])

  useEffect(() => {
    if (notionSync.notionEnabled && notionSync.notionPhases.length > 0) {
      const { correspondances, nonRapprochees } = rapprocherPhasesNotion(hookPhases, notionSync.notionPhases)
      notionIdMapRef.current = correspondances
      // Seules les phases Notion sans équivalent en base s'ajoutent à l'affichage
      setPhases([...hookPhases, ...nonRapprochees])
    } else {
      setPhases(hookPhases)
    }
  }, [hookPhases, notionSync.notionEnabled, notionSync.notionPhases])

  // Toast quand une mise à jour Notion arrive via WS
  useEffect(() => {
    if (!notionSync.lastUpdateAt) return
    setNotionToast(true)
  }, [notionSync.lastUpdateAt])

  // L'état entier est rechargé quand on change d'affaire : l'historique
  // précédent ne s'applique plus à rien.
  useEffect(() => { resetHistorique() }, [affaireId, resetHistorique])

  // ── CPM (chemin critique, recalculé après chaque changement de phases) ────────
  const criticalIds = useMemo(() => computeCriticalPath(phases, periodes), [phases, periodes])

  // ── Phases triées par ordre — passées aux deux sous-composants ────────────────
  const sortedPhases = useMemo(
    () => [...phases].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0)),
    [phases]
  )

  // ── Semaine de référence — recalculée dynamiquement avec -4 sem de marge ──────
  const refDate = useMemo(() => {
    if (phases.length === 0) {
      const cw = getCurrentWeek()
      return addWeeks(cw.semaine, cw.annee, -4)
    }
    let minSemaine = phases[0].semaine_debut
    let minAnnee   = phases[0].annee_debut
    phases.forEach(p => {
      if (p.annee_debut < minAnnee ||
        (p.annee_debut === minAnnee && p.semaine_debut < minSemaine)) {
        minSemaine = p.semaine_debut
        minAnnee   = p.annee_debut
      }
    })
    return addWeeks(minSemaine, minAnnee, -4)
  }, [phases])

  // Semaine proposée à la création : la première libre après la dernière phase,
  // périodes bloquantes déduites.
  const prochaineSemaine = useMemo(
    () => getNextAvailableSemaine(phases, periodes),
    [phases, periodes]
  )

  const [semWidth, setSemWidth] = useState(() => {
    const saved = localStorage.getItem(`planning-etude-semwidth-${affaireId}`)
    const valeur = saved ? parseFloat(saved) : SEM_WIDTH_DEFAUT
    return Number.isFinite(valeur)
      ? Math.min(SEM_WIDTH_MAX, Math.max(SEM_WIDTH_MIN, valeur))
      : SEM_WIDTH_DEFAUT
  })

  useEffect(() => {
    localStorage.setItem(`planning-etude-semwidth-${affaireId}`, String(semWidth))
  }, [semWidth, affaireId])
  const [showConnections, setShowConnections] = useState(true)
  const [editingPhase, setEditingPhase] = useState(null)
  const [showPhaseModal, setShowPhaseModal] = useState(false)
  // Menu radial : phase touchée sur la timeline (repérée dans la sidebar) et
  // phase dont la suppression attend confirmation
  const [phaseSelectionneeId, setPhaseSelectionneeId] = useState(null)
  const [phaseASupprimer, setPhaseASupprimer] = useState(null)
  const [phaseModalMode, setPhaseModalMode] = useState('edit')
  const [showJalonsModal, setShowJalonsModal] = useState(false)

  const [showExportModal, setShowExportModal] = useState(false)
  const [showPeriodesModal, setShowPeriodesModal] = useState(false)
  const [showOptionsPanel, setShowOptionsPanel] = useState(false)

  const [rowHeight, setRowHeight] = useState(() => {
    const saved = parseInt(localStorage.getItem(`planning-etude-row-height-${affaireId}`), 10)
    return ROW_HEIGHT_OPTIONS.some((o) => o.value === saved) ? saved : ROW_HEIGHT_DEFAUT
  })

  useEffect(() => {
    localStorage.setItem(`planning-etude-row-height-${affaireId}`, String(rowHeight))
  }, [rowHeight, affaireId])
  const [drawMode, setDrawMode] = useState(false)
  const [createDefaults, setCreateDefaults] = useState(null)

  const handleNewPhase = useCallback(() => {
    setCreateDefaults(null)
    setEditingPhase(null)
    setPhaseModalMode('create')
    setShowPhaseModal(true)
  }, [])

  // Fin du geste de dessin : ouvre la modale de création pré-remplie. `drawMode`
  // reste actif pour enchaîner plusieurs créations (comme le planning chantier).
  const handleDrawCreate = useCallback((plage) => {
    setCreateDefaults(plage)
    setEditingPhase(null)
    setPhaseModalMode('create')
    setShowPhaseModal(true)
  }, [])

  // Échap quitte le mode dessin
  useEffect(() => {
    if (!drawMode) return
    const handleKey = (e) => { if (e.key === 'Escape') setDrawMode(false) }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [drawMode])

  // ── Scroll sync ───────────────────────────────────────────────────────────────
  const sidebarRef = useRef(null)
  const timelineRef = useRef(null)
  const isScrolling = useRef(null)

  const syncScroll = useCallback((source, scrollTop) => {
    if (isScrolling.current && isScrolling.current !== source) return
    isScrolling.current = source
    if (source === 'sidebar' && timelineRef.current) timelineRef.current.scrollTop = scrollTop
    else if (source === 'timeline' && sidebarRef.current) sidebarRef.current.scrollTop = scrollTop
    requestAnimationFrame(() => { isScrolling.current = null })
  }, [])

  // ── Zoom molette (⌘/Ctrl + molette), centré sur le curseur ────────────────────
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
      const ratio = el.scrollWidth > 0 ? (el.scrollLeft + cursorX) / el.scrollWidth : 0
      const direction = e.deltaY > 0 ? -1 : 1

      setSemWidth(w => Math.min(SEM_WIDTH_MAX, Math.max(SEM_WIDTH_MIN, w + direction * 2)))

      // Conserver le point sous le curseur après le changement de largeur
      requestAnimationFrame(() => {
        if (timelineRef.current) {
          timelineRef.current.scrollLeft = Math.max(0, ratio * timelineRef.current.scrollWidth - cursorX)
        }
      })

      setShowZoomToast(true)
      clearTimeout(zoomToastTimer.current)
      zoomToastTimer.current = setTimeout(() => setShowZoomToast(false), 1500)
    }

    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  // `loading`/`error` : tant qu'ils sont actifs le composant rend un écran de
  // substitution, donc `timelineRef.current` vaut encore null au premier passage.
  }, [loading, error])

  useEffect(() => () => clearTimeout(zoomToastTimer.current), [])

  // ── Zoom au pincement (iPad), mêmes bornes que la molette ─────────────────────
  usePincementZoom(timelineRef, {
    actif: !loading && !error,
    lire: () => semWidth,
    appliquer: setSemWidth,
    min: SEM_WIDTH_MIN,
    max: SEM_WIDTH_MAX,
    pas: 0.5,
    surZoom: () => {
      setShowZoomToast(true)
      clearTimeout(zoomToastTimer.current)
      zoomToastTimer.current = setTimeout(() => setShowZoomToast(false), 1500)
    },
  })

  // ── Pan (clic molette + glisser) ──────────────────────────────────────────────
  const [isPanning, setIsPanning] = useState(false)
  const panStartRef = useRef({ x: 0, scrollLeft: 0 })

  const handleTimelineMouseDown = useCallback((e) => {
    if (e.button !== 1) return
    e.preventDefault()   // coupe aussi l'autoscroll natif du navigateur
    if (!timelineRef.current) return
    panStartRef.current = { x: e.clientX, scrollLeft: timelineRef.current.scrollLeft }
    setIsPanning(true)
  }, [])

  useEffect(() => {
    if (!isPanning) return
    const handleMove = (e) => {
      if (!timelineRef.current) return
      timelineRef.current.scrollLeft = panStartRef.current.scrollLeft - (e.clientX - panStartRef.current.x)
    }
    const handleUp = (e) => { if (e.button === 1) setIsPanning(false) }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
    }
  }, [isPanning])

  // Centrage sur la semaine courante au premier affichage seulement. Recentrer
  // à chaque changement de la semaine de référence faisait sauter la vue dès
  // qu'on glissait la première phase. Quand cette référence bouge, le
  // défilement est compensé pour que le contenu reste à sa place à l'écran.
  // Mise en page synchrone : la compensation doit précéder l'affichage.
  const refVueRef = useRef(null)
  const aDesPhases = phases.length > 0
  useLayoutEffect(() => {
    const el = timelineRef.current
    if (!el || !aDesPhases) return
    const precedente = refVueRef.current
    refVueRef.current = { semaine: refDate.semaine, annee: refDate.annee }
    if (!precedente) {
      const cw = getCurrentWeek()
      const currentX = weeksBetween(refDate.semaine, refDate.annee, cw.semaine, cw.annee) * semWidth
      el.scrollLeft = Math.max(0, currentX - 8 * semWidth)
      return
    }
    const decalage = weeksBetween(precedente.semaine, precedente.annee, refDate.semaine, refDate.annee)
    if (decalage !== 0) el.scrollLeft = Math.max(0, el.scrollLeft - decalage * semWidth)
  // `semWidth` est lu sans être une dépendance : zoomer ne doit pas recentrer.
  // `loading` : la timeline n'existe pas encore pendant le chargement.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refDate.semaine, refDate.annee, aDesPhases, loading])

  // Une autre affaire se centre à nouveau sur la semaine courante
  useEffect(() => { refVueRef.current = null }, [affaireId])

  const signalerErreur = useCallback((message) => {
    console.error('Planning étude —', message)
    setErreurBandeau(message)
  }, [])

  // ── Import d'un planning venu d'une autre affaire ───────────────────────────
  // Comme au chantier, mais l'unité est la semaine ISO : la date choisie est
  // ramenée à sa semaine avant de calculer l'écart.
  const [showImport, setShowImport] = useState(false)
  const [sourcesImport, setSourcesImport] = useState(null)

  // Recherche du bandeau : les fenêtres de la barre d'outils
  useOuvertureRecherche({
    'nouvelle-phase': () => { if (!lectureSeule) handleNewPhase() },
    'periodes': () => { if (!lectureSeule) setShowPeriodesModal(true) },
    'echeances': () => { if (!lectureSeule) setShowJalonsModal(true) },
    'import-planning': () => { if (!lectureSeule) ouvrirImport() },
    'export-pdf': () => setShowExportModal(true),
    'affichage': () => setShowOptionsPanel(true),
  }, { pret: !loading })

  const ouvrirImport = async () => {
    setShowImport(true)
    if (sourcesImport) return
    const { data, error } = await listerAffairesSources('planning_etude_phases', affaireId)
    if (error) { signalerErreur(`Impossible de lister les affaires : ${error.message}`); return }
    setSourcesImport(data)
  }

  const moteurImport = useMemo(() => ({
    libelle: 'planning d’étude',
    sources: sourcesImport?.sources ?? new Map(),
    charger: chargerPlanningEtudeSource,
    debutPropose: (source) => dateDeSemaine(debutEtude(source)),
    preparer: (source, debutISO) => preparerImportEtude({
      source,
      existant: { phases: phases.filter(estPhasePersistee) },
      nouveauDebut: semaineDeDate(debutISO),
    }),
    lignesResume: (plan) => {
      const { resume } = plan
      const lignes = [`${resume.phases} phase${resume.phases > 1 ? 's' : ''}`]
      if (resume.segments) lignes.push(`${resume.segments} segment${resume.segments > 1 ? 's' : ''}`)
      if (resume.liaisons) lignes.push(`${resume.liaisons} liaison${resume.liaisons > 1 ? 's' : ''}`)
      if (resume.jalons) lignes.push(`${resume.jalons} échéance${resume.jalons > 1 ? 's' : ''}`)
      return lignes
    },
    avertissements: () => [],
    ecartTexte: (plan) => {
      if (!plan.ecart) return null
      const n = Math.abs(plan.ecart)
      return `${plan.ecart > 0 ? '+' : '−'} ${n} semaine${n > 1 ? 's' : ''}`
    },
  }), [sourcesImport, phases])

  const handleImport = async (plan) => {
    saveSnapshot(takeSnapshot('Import d’un planning'))
    const { error } = await ecrireImportEtude(affaireId, plan)
    if (error) { retirerDernier(); return { error } }
    await refetch()
    await refetchSegments()
    setShowImport(false)
    return {}
  }

  // ── Enregistrement d'une modification et de ses décalages ────────────────────
  //
  // Supabase ne lève pas d'exception en cas d'échec : l'erreur est dans la
  // réponse. Sans ce contrôle, un échec laissait l'écran afficher des dates que
  // la base n'avait pas, jusqu'au rechargement suivant.
  //
  // `phaseId` nul : seules les phases décalées sont écrites (recalage après un
  // changement de périodes).
  const persistUpdates = useCallback(async (phaseId, changes, cascades) => {
    const resultats = await Promise.all([
      ...(phaseId != null
        ? [supabase.from('planning_etude_phases').update(changes).eq('id', phaseId)]
        : []),
      ...cascades.map((c) =>
        supabase.from('planning_etude_phases')
          .update({ semaine_debut: c.semaine_debut, annee_debut: c.annee_debut })
          .eq('id', c.id)
      ),
    ])
    const echec = resultats.find((r) => r?.error)
    if (echec) {
      signalerErreur(`Enregistrement impossible — ${echec.error.message}`)
      await refetch()
      return false
    }
    return true
  }, [refetch, signalerErreur])

  // Les gestes appliqués d'abord à l'écran (glisser, réordonner, recaler)
  // doivent aussi recharger `hookPhases` : la fusion avec Notion repart de lui
  // à chaque mise à jour Notion et ramènerait sinon les phases à leur ancienne
  // place — et le geste suivant calculerait ses dates sur ces données périmées.
  // Le rechargement attend la fin de toutes les écritures en cours, pour ne
  // pas ramener brièvement à l'écran un geste encore en vol.
  const ecrituresEnCoursRef = useRef(0)
  const ecrireEtRecharger = useCallback(async (ecriture) => {
    ecrituresEnCoursRef.current += 1
    let ok
    try {
      ok = await ecriture()
    } finally {
      ecrituresEnCoursRef.current -= 1
    }
    if (ok && ecrituresEnCoursRef.current === 0) await refetch()
    return ok
  }, [refetch])

  // ── Phase CRUD ─────────────────────────────────────────────────────────────────
  // Renvoie false en cas d'échec : la modale reste alors ouverte.
  const handleSavePhase = useCallback(async (data) => {
    if (phaseModalMode === 'create') {
      // Sans ordre explicite, la base met 0 : la phase s'insérait en tête (ou
      // en deuxième ligne) au lieu de s'ajouter à la fin.
      const ordre = phases.reduce((max, p) => {
        const o = Number(p.ordre)
        return Number.isFinite(o) ? Math.max(max, o) : max
      }, -1) + 1
      saveSnapshot(takeSnapshot('Nouvelle phase'))
      const { error: err } = await addPhase({ ...data, ordre })
      if (err) {
        signalerErreur(`Création impossible — ${err.message}`)
        await refetch()
        return false
      }
      return true
    }

    const { id: cible, ...changes } = data
    // Phase venue de Notion : rien en base à modifier
    if (cible == null) return false
    // La phase est relue par id dans l'état courant : la modale, flottante,
    // a pu rester ouverte pendant que la phase était glissée ou liée.
    const ancienne = phases.find((ph) => ph.id === cible)
    if (!ancienne) {
      signalerErreur('Enregistrement impossible — la phase n’existe plus')
      await refetch()
      return false
    }
    // Instantané pris seulement si l'enregistrement modifie réellement la
    // phase : valider la modale sans rien changer ne doit pas consommer une
    // étape d'historique, sinon le Ctrl+Z suivant paraîtrait sans effet.
    const modifie = Object.keys(changes).some((c) => (ancienne[c] ?? null) !== (changes[c] ?? null))
    if (!modifie) return true
    saveSnapshot(takeSnapshot(`Modification « ${changes.nom ?? ancienne.nom ?? ''} »`))
    // Même calcul que le glissement : une durée ou un début changés dans la
    // modale décalent aussi les phases suivantes.
    const { changes: finalChanges, cascades } = calculerModificationPhase(phases, cible, changes, periodes)
    const ok = await persistUpdates(cible, finalChanges, cascades)
    if (ok) await refetch()
    return ok
  }, [phaseModalMode, addPhase, phases, periodes, persistUpdates, refetch, saveSnapshot, takeSnapshot, signalerErreur])

  const handleDeletePhase = useCallback(async (id) => {
    if (id == null) return false
    saveSnapshot(takeSnapshot(`Suppression « ${phases.find((ph) => ph.id === id)?.nom ?? ''} »`))
    const { error: err } = await deletePhase(id)
    if (err) {
      signalerErreur(`Suppression impossible — ${err.message}`)
      await refetch()
      return false
    }
    // La suppression se propage en base aux segments (on delete cascade) mais
    // pas au state local : sans ce filtre ils resteraient affichés, et
    // l'annulation ne saurait pas les recréer.
    replaceSegments(segments.filter((sg) => sg.phase_id !== id))
    return true
  }, [deletePhase, phases, segments, replaceSegments, saveSnapshot, takeSnapshot, refetch, signalerErreur])

  // ── Duplication (menu radial) ─────────────────────────────────────────────────
  // La copie se place juste sous l'original et démarre la semaine qui suit sa
  // fin effective ; elle n'hérite pas de sa liaison, qui la ferait démarrer
  // avec l'original.
  const handleDuplicatePhase = useCallback(async (phase) => {
    if (phase?.id == null) return
    const fin = finEffectivePhase(phase, periodes)
    const ordre = (Number(phase.ordre) || 0) + 1
    const suivantes = phases.filter((p) => estPhasePersistee(p) && p.id !== phase.id && (Number(p.ordre) || 0) >= ordre)
    const copie = {
      ...Object.fromEntries(COLONNES_PHASE.map((c) => [c, phase[c] ?? null])),
      affaire_id: affaireId,
      nom: `${phase.nom} (copie)`,
      semaine_debut: fin.semaine, annee_debut: fin.annee,
      depends_on: null, lag_semaines: 0, ordre,
    }
    saveSnapshot(takeSnapshot(`Duplication « ${phase.nom} »`))
    const resultats = await Promise.all([
      supabase.from('planning_etude_phases').insert([copie]),
      ...suivantes.map((p) =>
        supabase.from('planning_etude_phases').update({ ordre: (Number(p.ordre) || 0) + 1 }).eq('id', p.id)),
    ])
    const echec = resultats.find((r) => r?.error)
    if (echec) {
      retirerDernier()
      signalerErreur(`Duplication impossible — ${echec.error.message}`)
    }
    await refetch()
  }, [phases, periodes, affaireId, saveSnapshot, takeSnapshot, retirerDernier, signalerErreur, refetch])

  // ── Réordonnancement par drag & drop ─────────────────────────────────────────
  const handleReorder = useCallback(async (reorderedPhases) => {
    const ordreActuel = new Map(phases.map((p) => [p.id, p.ordre]))
    const aEcrire = reorderedPhases.filter((p) => estPhasePersistee(p) && ordreActuel.get(p.id) !== p.ordre)
    if (aEcrire.length === 0) return
    saveSnapshot(takeSnapshot('Réorganisation des phases'))
    setPhases(reorderedPhases)
    await ecrireEtRecharger(async () => {
      const resultats = await Promise.all(
        aEcrire.map((p) =>
          supabase.from('planning_etude_phases').update({ ordre: p.ordre }).eq('id', p.id)
        )
      )
      const echec = resultats.find((r) => r?.error)
      if (!echec) return true
      signalerErreur(`Réorganisation impossible — ${echec.error.message}`)
      await refetch()
      return false
    })
  }, [phases, refetch, saveSnapshot, takeSnapshot, ecrireEtRecharger, signalerErreur])

  // ── Drag/resize avec cascade optimiste ────────────────────────────────────────
  //
  // Le calcul se fait AVANT setPhases, depuis l'état courant. Il était auparavant
  // fait dans la fonction passée à setPhases, dont on récupérait le résultat pour
  // l'enregistrer : React n'exécute cette fonction qu'au rendu suivant, donc
  // l'enregistrement partait avec une liste de décalages vide. Les phases
  // suivantes bougeaient à l'écran mais pas en base, et revenaient à leur place
  // au premier rechargement.
  const handlePhaseUpdate = useCallback((phaseId, changes) => {
    // Sans id, `p.id === phaseId` viserait toutes les phases Notion à la fois
    if (phaseId == null) return
    // L'aperçu du glissement se fait en manipulant le DOM : l'état local n'a
    // pas encore bougé, l'instantané pris ici est donc bien celui d'avant.
    saveSnapshot(takeSnapshot(
      changes.duree_semaines != null && changes.semaine_debut == null
        ? 'Redimensionnement d’une phase'
        : 'Déplacement d’une phase'
    ))

    const { changes: finalChanges, cascades } = calculerModificationPhase(phases, phaseId, changes, periodes)
    const cascadeMap = new Map(cascades.map((c) => [c.id, c]))
    const next = phases.map((p) => {
      if (p.id === phaseId) return { ...p, ...finalChanges }
      const c = cascadeMap.get(p.id)
      return c ? { ...p, semaine_debut: c.semaine_debut, annee_debut: c.annee_debut } : p
    })
    setPhases(next)

    ecrireEtRecharger(() => persistUpdates(phaseId, finalChanges, cascades))

    const notionId = notionIdMapRef.current.get(phaseId)
    const phaseModifiee = next.find((p) => p.id === phaseId)
    if (notionId && phaseModifiee) {
      notionSync.pushToNotion(notionId, phaseModifiee)
    }
  }, [phases, persistUpdates, ecrireEtRecharger, notionSync.pushToNotion, periodes, saveSnapshot, takeSnapshot])

  // ── Commit d'un segment après drag/resize dans la timeline ────────────────────
  // Le geste sur un segment applique `updateSegmentLocal` juste avant le commit :
  // l'instantané est pris au mousedown et mis en attente. Il n'entre dans
  // l'historique qu'ici, une fois le geste abouti — un simple clic sur un
  // segment ne laisse donc pas d'entrée vide.
  const handleSegmentDragBegin = useCallback((label) => {
    beginPending(takeSnapshot(label))
  }, [beginPending, takeSnapshot])

  const handleSegmentCommit = useCallback(async (segmentId, changes) => {
    commitPending()
    const { error: err } = await updateSegment(segmentId, changes)
    // Le segment a déjà été déplacé à l'écran : le recharger le remet à la
    // position que la base a gardée.
    if (err) {
      signalerErreur(`Déplacement du segment impossible — ${err.message}`)
      await refetchSegments()
    }
  }, [updateSegment, commitPending, refetchSegments, signalerErreur])

  // ── Segments modifiés depuis la modale ───────────────────────────────────────
  // Chaque action crée son étape d'historique : sans elle, Ctrl+Z défaisait en
  // même temps l'action précédente et celle-ci.
  const avecErreurSegment = useCallback(async (label, action) => {
    saveSnapshot(takeSnapshot(label))
    const resultat = await action()
    if (resultat?.error) {
      signalerErreur(`${label} impossible — ${resultat.error.message}`)
      await refetchSegments()
    }
    return resultat
  }, [saveSnapshot, takeSnapshot, signalerErreur, refetchSegments])

  const handleAddSegment = useCallback((phaseId, data) =>
    avecErreurSegment('Ajout d’un segment', () => addSegment(phaseId, data)),
  [avecErreurSegment, addSegment])

  const handleUpdateSegment = useCallback((id, changes) =>
    avecErreurSegment('Modification d’un segment', () => updateSegment(id, changes)),
  [avecErreurSegment, updateSegment])

  const handleDeleteSegment = useCallback((id) =>
    avecErreurSegment('Suppression d’un segment', () => deleteSegment(id)),
  [avecErreurSegment, deleteSegment])

  // ── Application d'un instantané ─────────────────────────────────────────────
  //
  // On écrit le strict nécessaire : les lignes modifiées, celles créées depuis
  // l'instantané (à supprimer) et celles supprimées depuis (à recréer avec leur
  // identifiant, pour que les segments continuent de les viser).
  const appliquerSnapshot = useCallback(async (depuis, vers) => {
    const diff = diffSnapshotsEtude(depuis, vers)
    if (diffEstVide(diff)) return true

    // Affichage immédiat, écriture ensuite.
    setPhases(vers.phases)
    replaceSegments(vers.segments)
    if (diff.jalons.updates.length) {
      const changements = new Map(diff.jalons.updates.map((u) => [u.id, u.changes]))
      setJalons((prev) => prev.map((j) => (changements.has(j.id) ? { ...j, ...changements.get(j.id) } : j)))
    }

    // Les segments partent en premier : une phase ne peut être supprimée tant
    // qu'un segment la référence, et un segment ne peut être recréé avant sa
    // phase. L'ordre inverse est appliqué de chaque côté.
    const vague1 = await Promise.all([
      ...diff.segments.deletions.map((id) =>
        supabase.from('planning_etude_segments').delete().eq('id', id)),
      ...(diff.phases.insertions.length
        ? [supabase.from('planning_etude_phases').insert(
            diff.phases.insertions.map((ph) => ({ ...ph, affaire_id: ph.affaire_id ?? affaireId })))]
        : []),
    ])

    const vague2 = await Promise.all([
      ...diff.phases.updates.map((u) =>
        supabase.from('planning_etude_phases').update(u.changes).eq('id', u.id)),
      ...diff.segments.updates.map((u) =>
        supabase.from('planning_etude_segments').update(u.changes).eq('id', u.id)),
      ...(diff.segments.insertions.length
        ? [supabase.from('planning_etude_segments').insert(
            diff.segments.insertions.map((sg) => ({ ...sg, affaire_id: sg.affaire_id ?? affaireId })))]
        : []),
      ...diff.phases.deletions.map((id) =>
        supabase.from('planning_etude_phases').delete().eq('id', id)),
      ...diff.jalons.updates.map((u) =>
        supabase.from('planning_etude_jalons').update(u.changes).eq('id', u.id)),
    ])

    const echec = [...vague1, ...vague2].find((r) => r?.error)
    if (echec?.error) signalerErreur(`Annulation impossible — ${echec.error.message}`)
    // `phases` local dérive de `hookPhases` (fusion Notion) : sans ce
    // rechargement, la prochaine opération du hook repartirait de son état
    // d'avant l'annulation et la réappliquerait.
    await Promise.all([refetch(), refetchSegments()])
    return !echec?.error
  }, [affaireId, replaceSegments, setJalons, refetch, refetchSegments, signalerErreur])

  // ── Jalons : roue, accroche, recalage ───────────────────────────────────────
  //
  // Déplacer, accrocher et détacher : une étape d'historique chacun. Créer,
  // renommer, supprimer restent hors historique, comme dans leur fenêtre.
  const [jalonReglages, setJalonReglages] = useState(null)
  // Échéances partagées avec Notion (migration 071) : synchronisées à
  // l'ouverture et après chaque changement ; une carte à plusieurs dates
  // verrouille son échéance (elle se modifie dans Notion)
  const notion = useEcheancesNotion({
    affaireId, codeAffaire: affaire?.code_affaire, origine: 'etude', jalons,
    pret: !loading && !lectureSeule, onChangementsApp: refetch,
  })
  const jalonsAffiches = useMemo(() => jalons.map((j) => ({
    ...j, notion: notion.lies.has(j.id), notionVerrou: notion.verrouilles.has(j.id),
  })), [jalons, notion])

  const peutAccrocher = ancrageDisponible(jalons)

  const handleJalonModif = useCallback(async (id, changes, label) => {
    saveSnapshot(takeSnapshot(label))
    setJalons((prev) => prev.map((j) => (j.id === id ? { ...j, ...changes } : j)))
    const { error: err } = await supabase.from('planning_etude_jalons').update(changes).eq('id', id)
    if (err) {
      retirerDernier()
      signalerErreur(`Échéance non enregistrée — ${err.message}`)
      await refetch()
    }
  }, [saveSnapshot, takeSnapshot, setJalons, retirerDernier, signalerErreur, refetch])

  const handleJalonAccroche = useCallback((id, cible, bord) => {
    const jalon = jalons.find((j) => j.id === id)
    if (!jalon) return
    const champs = champsAccrocheEtude(cible, bord)
    const position = semaineAncre({ ...jalon, ...champs }, { phases, segments, periodes })
    handleJalonModif(id, { ...champs, ...(position ?? {}) }, `Accroche de l’échéance « ${jalon.label} »`)
  }, [jalons, phases, segments, periodes, handleJalonModif])

  const handleJalonSupprime = useCallback(async (jalon) => {
    if (!window.confirm(`Supprimer l’échéance « ${jalon.label} » ?`)) return
    setJalons((prev) => prev.filter((j) => j.id !== jalon.id))
    const { error: err } = await supabase.from('planning_etude_jalons').delete().eq('id', jalon.id)
    if (err) { signalerErreur(`Suppression de l’échéance impossible — ${err.message}`); await refetch() }
  }, [setJalons, signalerErreur, refetch])

  // Un jalon accroché suit sa barre, quel que soit le chemin (glissement,
  // fiche, liens, congés, annulation, rechargement) : on compare après coup.
  // Attend que segments et congés soient chargés, sinon une fin calculée sans
  // congés partirait en base.
  useEffect(() => {
    if (loading || segmentsEnChargement || periodesEnChargement) return
    const aRecaler = jalonsARecalerEtude(jalons, { phases, segments, periodes })
    if (aRecaler.length === 0) return
    const minuteur = setTimeout(async () => {
      const positions = new Map(aRecaler.map((r) => [r.id, r]))
      setJalons((prev) => prev.map((j) => {
        const r = positions.get(j.id)
        return r ? { ...j, semaine: r.semaine, annee: r.annee } : j
      }))
      const resultats = await Promise.all(aRecaler.map((r) =>
        supabase.from('planning_etude_jalons').update({ semaine: r.semaine, annee: r.annee }).eq('id', r.id)))
      const echec = resultats.find((r) => r.error)
      if (echec) signalerErreur(`Échéance accrochée non recalée — ${echec.error.message}`)
    }, 300)
    return () => clearTimeout(minuteur)
  }, [jalons, phases, segments, periodes, loading, segmentsEnChargement, periodesEnChargement, setJalons, signalerErreur])

  const handleUndo = useCallback(async () => {
    const courant = takeSnapshot()
    const precedent = undo(courant)
    if (!precedent) return
    await appliquerSnapshot(courant, precedent)
  }, [undo, takeSnapshot, appliquerSnapshot])

  const handleRedo = useCallback(async () => {
    const courant = takeSnapshot()
    const suivant = redo(courant)
    if (!suivant) return
    await appliquerSnapshot(courant, suivant)
  }, [redo, takeSnapshot, appliquerSnapshot])

  // ── Raccourcis clavier ──────────────────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e) => {
      // Ni pendant une saisie, ni dans une zone éditable : le geste y a un autre
      // sens (annuler la frappe, pas la dernière action du planning).
      const tag = document.activeElement?.tagName
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      if (document.activeElement?.isContentEditable) return
      const touche = e.key.toLowerCase()
      if (touche !== 'z' && touche !== 'y') return
      if (!e.ctrlKey && !e.metaKey) return

      const versLeFutur = (touche === 'z' && e.shiftKey) || touche === 'y'
      e.preventDefault()
      if (versLeFutur) { if (canRedo) handleRedo() }
      else if (canUndo) handleUndo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canUndo, canRedo, handleUndo, handleRedo])

  // ── Export Excel ──────────────────────────────────────────────────────────────
  // `density` vient de la modale d'export ; à défaut (bouton Excel direct de la
  // barre d'outils), on reprend la densité affichée à l'écran.
  const handleExportExcel = useCallback(({ density } = {}) => {
    exportPlanningEtudeExcel({
      phases: sortedPhases, segments, jalons, periodes, affaire,
      refSemaine: refDate.semaine, refAnnee: refDate.annee,
      density: density ?? densityFromRowHeight(rowHeight),
    })
  }, [sortedPhases, segments, jalons, periodes, affaire, refDate, rowHeight])

  // ── Dependencies ──────────────────────────────────────────────────────────────
  // Chaque liaison crée son étape d'historique : sans elle, Ctrl+Z défaisait
  // aussi l'action précédente.
  const handleDependencyCreate = useCallback(async (fromPhaseId, toPhaseId, lagSemaines) => {
    if (fromPhaseId == null || toPhaseId == null) return
    // Une boucle rendrait la propagation des dates indéterminée
    if (creeraitUnCycle(phases, toPhaseId, fromPhaseId)) return
    saveSnapshot(takeSnapshot('Ajout d’une dépendance'))
    const { error: err } = await supabase.from('planning_etude_phases')
      .update({ depends_on: fromPhaseId, lag_semaines: lagSemaines })
      .eq('id', toPhaseId)
    if (err) signalerErreur(`Liaison impossible — ${err.message}`)
    await refetch()
  }, [phases, refetch, saveSnapshot, takeSnapshot, signalerErreur])

  const handleDependencyDelete = useCallback(async (fromPhaseId, toPhaseId) => {
    if (toPhaseId == null) return
    saveSnapshot(takeSnapshot('Suppression d’une dépendance'))
    const { error: err } = await supabase.from('planning_etude_phases')
      .update({ depends_on: null, lag_semaines: 0 })
      .eq('id', toPhaseId)
    if (err) signalerErreur(`Suppression de la liaison impossible — ${err.message}`)
    await refetch()
  }, [refetch, saveSnapshot, takeSnapshot, signalerErreur])

  // ── Périodes bloquantes ───────────────────────────────────────────────────────
  //
  // Ajouter, modifier ou retirer une période déplace la fin effective des
  // phases qu'elle touche, sans qu'aucune phase n'ait été modifiée : les phases
  // dépendantes doivent être recalées, sinon elles resteraient à leur ancienne
  // place jusqu'au prochain geste sur leur prédécesseur. Le hook de périodes
  // est partagé avec le planning chantier : ses fonctions sont enveloppées ici.
  //
  // La liste des périodes après l'action est reconstruite localement : l'état
  // du hook ne sera à jour qu'au rendu suivant.
  const recalerApresPeriodes = useCallback(async (nouvellesPeriodes) => {
    const decalages = recalerPhasesDependantes(phases, nouvellesPeriodes)
    if (decalages.length === 0) return
    saveSnapshot(takeSnapshot('Recalage après modification des périodes'))
    const parId = new Map(decalages.map((d) => [d.id, d]))
    setPhases(phases.map((p) => {
      const d = parId.get(p.id)
      return d ? { ...p, semaine_debut: d.semaine_debut, annee_debut: d.annee_debut } : p
    }))
    await ecrireEtRecharger(() => persistUpdates(null, null, decalages))
  }, [phases, saveSnapshot, takeSnapshot, ecrireEtRecharger, persistUpdates])

  const handleAddPeriode = async (data) => {
    const resultat = await addPeriode(data)
    if (!resultat.error && resultat.data) await recalerApresPeriodes([...periodes, resultat.data])
    return resultat
  }

  const handleUpdatePeriode = async (id, changes) => {
    const resultat = await updatePeriode(id, changes)
    if (!resultat.error) {
      await recalerApresPeriodes(periodes.map((p) => (p.id === id ? { ...p, ...changes } : p)))
    }
    return resultat
  }

  const handleDeletePeriode = async (id) => {
    const resultat = await deletePeriode(id)
    if (!resultat.error) await recalerApresPeriodes(periodes.filter((p) => p.id !== id))
    return resultat
  }

  // La modale d'édition reçoit la phase relue dans l'état courant, pas l'objet
  // figé au clic : titre, segments et lecture seule restent à jour.
  const phaseEnEdition = useMemo(() => {
    if (!editingPhase) return null
    return phases.find((p) => clePhase(p) === clePhase(editingPhase)) ?? editingPhase
  }, [editingPhase, phases])

  // ── Loading / error ───────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div style={{ display: 'flex', height: 'calc(100vh - 52px)', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FAFAF9' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 32, height: 32, borderRadius: '50%', border: '2px solid #E8602C', borderTopColor: 'transparent', animation: 'spin 0.7s linear infinite' }} />
          <span style={{ fontSize: 13, color: '#9C9591' }}>Chargement du planning…</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ display: 'flex', height: 'calc(100vh - 52px)', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', maxWidth: 340 }}>
          <p style={{ fontWeight: 500, color: '#B8412C', marginBottom: 6 }}>Erreur de chargement</p>
          <p style={{ fontSize: 13, color: '#9C9591', marginBottom: 12 }}>{error}</p>
          <button onClick={refetch} style={{ fontSize: 13, color: '#E8602C', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>
            Réessayer
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 52px)', overflow: 'hidden', backgroundColor: '#FAFAF9' }}>
      <div data-print="hidden">
        {erreurBandeau && (
          <div style={{
            padding: '6px 12px', fontSize: 12, color: '#B8412C',
            background: 'rgba(184,65,44,0.08)', borderBottom: '0.5px solid rgba(184,65,44,0.2)',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span>{erreurBandeau}. Le planning a été rechargé.</span>
            <button
              onClick={() => setErreurBandeau(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', textDecoration: 'underline' }}
            >
              Fermer
            </button>
          </div>
        )}
        <GanttEtudeToolbar
          lectureSeule={lectureSeule}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          labelUndo={historique.labelUndo}
          labelRedo={historique.labelRedo}
          onAddTask={handleNewPhase}
          drawMode={drawMode}
          onSetDrawMode={setDrawMode}
          onOpenPeriodes={() => setShowPeriodesModal(true)}
          periodes={periodes}
          onExportPdf={() => setShowExportModal(true)}
          onExportExcel={handleExportExcel}
          onOpenJalons={() => setShowJalonsModal(true)}
          onOpenImport={ouvrirImport}
          onToggleConnections={() => setShowConnections(v => !v)}
          showConnections={showConnections}
          showOptionsPanel={showOptionsPanel}
          onToggleOptionsPanel={() => setShowOptionsPanel(v => !v)}
          notionEnabled={notionSync.notionEnabled}
          notionConnected={notionSync.notionConnected}
          onToggleNotion={notionSync.toggleNotion}
        />
      </div>

      {/* Lecture seule : ni geste sur les barres, ni saisie dans la liste */}
      <ZoneConsultation actif={lectureSeule}>
      <div id="gantt-etude-print-root" style={{ display: 'flex', flex: 1, overflow: 'hidden', position: 'relative' }}>
        {/* Sidebar */}
        <div
          ref={sidebarRef}
          onScroll={e => syncScroll('sidebar', e.target.scrollTop)}
          style={{
            width: 300, flexShrink: 0,
            overflowY: 'auto', overflowX: 'hidden',
            borderRight: '0.5px solid rgba(0,0,0,0.08)', backgroundColor: 'white',
            scrollbarWidth: 'none',
          }}
        >
          <GanttEtudeSidebar
            phases={sortedPhases}
            rowHeight={rowHeight}
            onEdit={p => { setEditingPhase(p); setPhaseModalMode('edit'); setShowPhaseModal(true) }}
            criticalIds={criticalIds}
            onReorder={handleReorder}
            phaseSelectionneeId={phaseSelectionneeId}
          />
        </div>

        {/* Timeline */}
        <div
          ref={timelineRef}
          onScroll={e => syncScroll('timeline', e.target.scrollTop)}
          onMouseDown={handleTimelineMouseDown}
          style={{
            flex: 1, overflow: 'auto',
            // Défilement à un doigt ; le zoom à deux doigts est celui du planning
            touchAction: 'pan-x pan-y',
            cursor: isPanning ? 'grabbing' : 'default',
            userSelect: isPanning ? 'none' : 'auto',
          }}
        >
          <GanttEtudeTimeline
            phases={sortedPhases}
            semWidth={semWidth}
            showConnections={showConnections}
            jalons={jalonsAffiches}
            peutAccrocher={peutAccrocher}
            onJalonModif={handleJalonModif}
            onJalonAccroche={handleJalonAccroche}
            onJalonDetache={(j) => handleJalonModif(j.id, CHAMPS_DETACHE_ETUDE, `Détachement de l’échéance « ${j.label} »`)}
            onJalonSupprime={handleJalonSupprime}
            onJalonReglages={(j) => { setJalonReglages(j.id); setShowJalonsModal(true) }}
            onAccrochageIndisponible={() => signalerErreur(
              'Accrocher une échéance demande la mise à jour 053 de la base (Supabase → SQL Editor).')}
            onPhaseClick={p => { setEditingPhase(p); setPhaseModalMode('edit'); setShowPhaseModal(true) }}
            onPhaseUpdate={handlePhaseUpdate}
            onDependencyCreate={handleDependencyCreate}
            onDependencyDelete={handleDependencyDelete}
            criticalIds={criticalIds}
            refSemaine={refDate.semaine}
            refAnnee={refDate.annee}
            segments={segments}
            getSegmentsForPhase={getSegmentsForPhase}
            updateSegmentLocal={updateSegmentLocal}
            onSegmentCommit={handleSegmentCommit}
            onSegmentDragBegin={handleSegmentDragBegin}
            periodes={periodes}
            drawMode={drawMode}
            onDrawCreate={handleDrawCreate}
            rowHeight={rowHeight}
            scrollRef={timelineRef}
            onPhaseDuplicate={handleDuplicatePhase}
            onPhaseAddSegment={(p) => handleAddSegment(p.id, segmentParDefautPhase(p, getSegmentsForPhase(p.id)))}
            onSegmentDelete={(seg) => handleDeleteSegment(seg.id)}
            onPhaseDelete={setPhaseASupprimer}
            onSelectionChange={setPhaseSelectionneeId}
          />
        </div>

        {/* Indicateur de zoom — apparaît brièvement à la molette */}
        {showZoomToast && (
          <div style={{
            position: 'absolute', top: 16, right: 16,
            background: 'rgba(31,27,23,0.85)', color: 'white',
            padding: '6px 12px', fontSize: 13,
            fontFamily: "'JetBrains Mono', monospace", fontWeight: 500,
            pointerEvents: 'none', zIndex: 50,
          }}>
            {Math.round(semWidth)} px/sem
          </div>
        )}

        {/* ── Panneau latéral d'options ─────────────────────────────────────
            Glisse depuis la droite par-dessus la timeline, comme le planning
            chantier. Le planning d'étude n'a qu'une granularité (la semaine) :
            le panneau ne contient donc que le zoom (actif en lecture seule). */}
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

          <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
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

            <p style={{
              fontSize: 10, fontWeight: 500, color: '#9C9591',
              textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
            }}>
              Zoom
            </p>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                onClick={() => setSemWidth(w => Math.max(SEM_WIDTH_MIN, w - 4))}
                disabled={semWidth <= SEM_WIDTH_MIN}
                style={{
                  width: 28, height: 28, border: '0.5px solid rgba(0,0,0,0.15)',
                  background: 'transparent',
                  cursor: semWidth <= SEM_WIDTH_MIN ? 'default' : 'pointer',
                  opacity: semWidth <= SEM_WIDTH_MIN ? 0.4 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}
              >
                <ZoomOut size={13} />
              </button>

              <div
                style={{ flex: 1, height: 4, background: '#E9E2D6', borderRadius: 2, position: 'relative', cursor: 'pointer' }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                  setSemWidth(Math.round(SEM_WIDTH_MIN + ratio * (SEM_WIDTH_MAX - SEM_WIDTH_MIN)))
                }}
              >
                <div style={{
                  position: 'absolute',
                  left: `${(semWidth - SEM_WIDTH_MIN) / (SEM_WIDTH_MAX - SEM_WIDTH_MIN) * 100}%`,
                  top: '50%', transform: 'translate(-50%, -50%)',
                  width: 14, height: 14, borderRadius: '50%',
                  background: '#E8602C', border: '2px solid white',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                }} />
              </div>

              <button
                onClick={() => setSemWidth(w => Math.min(SEM_WIDTH_MAX, w + 4))}
                disabled={semWidth >= SEM_WIDTH_MAX}
                style={{
                  width: 28, height: 28, border: '0.5px solid rgba(0,0,0,0.15)',
                  background: 'transparent',
                  cursor: semWidth >= SEM_WIDTH_MAX ? 'default' : 'pointer',
                  opacity: semWidth >= SEM_WIDTH_MAX ? 0.4 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}
              >
                <ZoomIn size={13} />
              </button>

              <span
                onDoubleClick={() => setSemWidth(SEM_WIDTH_DEFAUT)}
                title="Double-clic pour réinitialiser"
                style={{
                  fontSize: 10, color: '#9C9591', minWidth: 44, textAlign: 'center',
                  cursor: 'pointer', fontFamily: "'JetBrains Mono', monospace",
                }}
              >
                {Math.round(semWidth)} px/s
              </span>
            </div>
          </div>
        </div>
      </div>
      </ZoneConsultation>

      {/* ── Légende ── */}
      <div data-print="hidden" style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 16,
        padding: '7px 20px',
        borderTop: '0.5px solid rgba(0,0,0,0.08)',
        backgroundColor: 'white', flexShrink: 0,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 600, color: '#9C9591',
          letterSpacing: '0.06em', textTransform: 'uppercase', marginRight: 4,
        }}>
          Légende
        </span>
        {[
          { color: TYPE_COLORS.etude, label: 'Phase MOE (ESQ, APS, APD…)' },
          { color: TYPE_COLORS.validation, label: 'Validation / Visa' },
          { color: TYPE_COLORS.administratif, label: 'Période administrative', bariole: true },
          { color: TYPE_COLORS.chantier, label: 'Phase chantier' },
        ].map(item => (
          <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div style={{
              width: 24, height: 10, borderRadius: 3,
              // L'administratif est bariolé, comme ses barres dans la timeline
              background: item.bariole ? adminGradient(item.color) : item.color,
              flexShrink: 0,
            }} />
            <span style={{ fontSize: 11, color: '#5E5854' }}>{item.label}</span>
          </div>
        ))}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          borderLeft: '0.5px solid rgba(0,0,0,0.1)', paddingLeft: 12, marginLeft: 4,
        }}>
          {[
            { num: '1', label: 'Architecte' },
            { num: '2', label: 'BET' },
            { num: '3', label: 'Économiste' },
          ].map(item => (
            <div key={item.num} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{
                width: 16, height: 16, borderRadius: 3,
                backgroundColor: 'rgba(232,162,0,0.18)', color: '#B07C00',
                fontSize: 10, fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                {item.num}
              </span>
              <span style={{ fontSize: 11, color: '#5E5854' }}>{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      <PhaseEtudeModal
        open={showPhaseModal}
        onClose={() => { setShowPhaseModal(false); setCreateDefaults(null) }}
        phase={phaseEnEdition}
        phases={phases}
        periodes={periodes}
        onSave={handleSavePhase}
        onDelete={handleDeletePhase}
        mode={phaseModalMode}
        defaultSemaine={prochaineSemaine}
        createDefaults={createDefaults}
        getSegmentsForPhase={getSegmentsForPhase}
        addSegment={handleAddSegment}
        updateSegment={handleUpdateSegment}
        deleteSegment={handleDeleteSegment}
      />

      {showImport && (
        <ImportPlanningModal
          moteur={moteurImport}
          affaires={sourcesImport?.affaires ?? []}
          onValider={handleImport}
          onAnnuler={() => setShowImport(false)}
        />
      )}

      <JalonEtudeModal
        open={showJalonsModal}
        onClose={() => { setShowJalonsModal(false); setJalonReglages(null) }}
        jalons={jalons}
        verrouilles={notion.verrouilles}
        affaireId={affaireId}
        onRefetch={refetch}
        jalonInitialId={jalonReglages}
      />

      <ExportEtudeModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
        taches={phases}
        jalons={jalons}
        affaire={affaire}
        segments={segments}
        periodes={periodes}
        rowHeight={rowHeight}
        onExportExcel={handleExportExcel}
      />

      <PeriodesBloqueesModal
        open={showPeriodesModal}
        onClose={() => setShowPeriodesModal(false)}
        periodes={periodes}
        addPeriode={handleAddPeriode}
        updatePeriode={handleUpdatePeriode}
        deletePeriode={handleDeletePeriode}
      />

      {/* Confirmation de suppression demandée depuis le menu radial */}
      {phaseASupprimer && (
        <div style={{
          position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)',
          zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            backgroundColor: 'white', padding: '28px 32px', maxWidth: 420, width: '100%',
            border: '0.5px solid rgba(0,0,0,0.08)', boxShadow: '0 8px 40px rgba(0,0,0,0.12)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <div style={{
                width: 36, height: 36, borderRadius: 2, backgroundColor: '#FEF2F2',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <Trash2 size={18} style={{ color: '#B8412C' }} />
              </div>
              <span style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>Supprimer la phase</span>
            </div>
            <p style={{ fontSize: 13, color: '#5E5854', lineHeight: 1.6, marginBottom: 20 }}>
              La phase <strong style={{ color: '#1F1B17' }}>{phaseASupprimer.nom}</strong> et ses segments
              vont être supprimés. Les phases qui en dépendaient perdent leur liaison.
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setPhaseASupprimer(null)}
                style={{
                  padding: '0 16px', minHeight: 40, borderRadius: 2, fontSize: 13, cursor: 'pointer',
                  border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'transparent', color: '#374151',
                }}
              >
                Annuler
              </button>
              <button
                onClick={async () => {
                  const id = phaseASupprimer.id
                  setPhaseASupprimer(null)
                  await handleDeletePhase(id)
                }}
                style={{
                  padding: '0 16px', minHeight: 40, borderRadius: 2, fontSize: 13, fontWeight: 500,
                  border: 'none', backgroundColor: '#B8412C', color: 'white', cursor: 'pointer',
                }}
              >
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}

      {notionToast && (
        <Toast
          message="↔ Notion synchronisé"
          duration={2000}
          onDone={() => setNotionToast(false)}
        />
      )}
    </div>
  )
}
