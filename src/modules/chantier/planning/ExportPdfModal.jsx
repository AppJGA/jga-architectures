import { useState, useMemo, useEffect } from 'react'
import { FileDown, X } from 'lucide-react'
import { parseDate, formatDateISO, addWorkingDays } from './types'
import { generatePlanningChantierPdf, htmlApercuChantier, intervallesTache } from './generatePlanningChantierPdf'
import { COULEUR_LIGNE_AVANCEMENT } from './ligneAvancement'
import { SectionTextesPdf } from '../../../shared/planning/export/SectionTextesPdf'
import { ApercuPlanning } from '../../../shared/planning/export/ApercuPlanning'
import { ChoixFeuilles } from '../../../shared/planning/export/ChoixFeuilles'
import {
  STYLE_FENETRE, STYLE_CORPS, STYLE_REGLAGES, STYLE_COLONNE_APERCU,
} from '../../../shared/planning/export/styleFenetreExport'
import { lireTextesExport, ecrireTextesExport } from '../../../shared/planning/export/textesExport'

const LABEL = {
  fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
  letterSpacing: '0.06em', color: '#9C9591', display: 'block', marginBottom: 5,
}
const INPUT = {
  height: 34, padding: '0 10px', borderRadius: 3, fontSize: 12,
  border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: '#FAFAF9', outline: 'none',
  boxSizing: 'border-box', color: '#1F1B17', width: '100%',
}
const BTN = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  padding: '8px 14px', borderRadius: 2, fontSize: 12, cursor: 'pointer',
  border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151',
}
const BTN_PRIMARY = {
  ...BTN, backgroundColor: '#2A8A4E', color: 'white', border: 'none', fontWeight: 500,
}

const PAGE_FORMATS = [
  { label: 'A4 Portrait',  w: 210, h: 297 },
  { label: 'A4 Paysage',   w: 297, h: 210 },
  { label: 'A3 Portrait',  w: 297, h: 420 },
  { label: 'A3 Paysage',   w: 420, h: 297 },
  { label: 'A2 Paysage',   w: 594, h: 420 },
  { label: 'A1 Paysage',   w: 841, h: 594 },
]

const DENSITY_OPTIONS = [
  { label: 'Compact', value: 'compact' },
  { label: 'Normal', value: 'normal' },
  { label: 'Confort', value: 'confort' },
]

// Même seuils que l'export Excel, pour que les deux exports proposent la même
// densité par défaut à partir du réglage affiché à l'écran.
function densityFromRowHeight(rowHeight) {
  if (rowHeight <= 28) return 'compact'
  if (rowHeight >= 44) return 'confort'
  return 'normal'
}

// Plage par défaut : l'étendue réelle de ce que l'export dessinera — délais,
// segments et fermetures compris —, bordée d'une semaine de marge.
function computeRange(tasks, segments, periodes) {
  const intervalles = tasks.flatMap(t => intervallesTache(t, segments, periodes))
  if (!intervalles.length) {
    const d = new Date()
    const end = new Date(d)
    end.setMonth(end.getMonth() + 3)
    return { debut: formatDateISO(addWorkingDays(d, -5)), fin: formatDateISO(addWorkingDays(end, 5)) }
  }
  let minDate = intervalles[0].debut
  let maxEnd = intervalles[0].fin
  for (const { debut, fin } of intervalles) {
    if (debut < minDate) minDate = debut
    if (fin > maxEnd) maxEnd = fin
  }
  return {
    debut: formatDateISO(addWorkingDays(minDate, -5)),
    fin:   formatDateISO(addWorkingDays(maxEnd, 5)),
  }
}

// Valeur par défaut stable : un `[]` recréé à chaque rendu relancerait le calcul
// de la plage, et l'effet d'ouverture écraserait les dates saisies.
const AUCUN = []

const TEXTES_VIDES = { entete: '', pied: '' }

export function ExportPdfModal({
  open, onClose, lots = [], tasks = [], jalons = [], affaire = {},
  zones = [], colorMode = 'lot', viewMode = 'day', groupMode = 'lot', rowHeight = 36,
  resume = false, ligneAvancement = false, onExportExcel,
  segments = AUCUN, dependances = [], periodes = AUCUN,
  // Vue Détail d'une zone ou d'un lot : { titre, lignes } (lignes de l'écran)
  detail = null,
}) {
  const computed = useMemo(() => computeRange(tasks, segments, periodes), [tasks, segments, periodes])

  const [dateDebut,   setDateDebut]   = useState(computed.debut)
  const [dateFin,     setDateFin]     = useState(computed.fin)

  // Dates affichées en en-tête. Elles suivent la période d'export tant que
  // l'utilisateur ne les a pas modifiées ; une fois saisies à la main, elles
  // deviennent indépendantes — c'est tout l'intérêt du réglage (afficher une
  // période contractuelle qui ne coïncide pas avec la plage imprimée).
  const [headerDebut, setHeaderDebut] = useState(computed.debut)
  const [headerFin,   setHeaderFin]   = useState(computed.fin)
  const [headerLibre, setHeaderLibre] = useState(false)
  const [formatTab,   setFormatTab]   = useState('standard')
  const [fmtIdx,      setFmtIdx]      = useState(3)   // A3 Paysage par défaut
  const [customW,     setCustomW]     = useState(420)
  const [customH,     setCustomH]     = useState(297)
  // Une seule feuille par défaut : un planning se lit d'un coup d'œil
  const [uneFeuille,   setUneFeuille]   = useState(true)
  const [isLandscape, setIsLandscape] = useState(true)
  const [exportColorMode, setExportColorMode] = useState(colorMode ?? 'lot')
  const [exportViewMode,  setExportViewMode]  = useState(viewMode ?? 'day')
  const [exportDependances, setExportDependances] = useState(true)
  const [exportResume, setExportResume] = useState(resume)
  const [exportLigneAvancement, setExportLigneAvancement] = useState(ligneAvancement)
  const [exportGroupMode, setExportGroupMode] = useState(groupMode ?? 'lot')
  const [exportDensity, setExportDensity] = useState(() => densityFromRowHeight(rowHeight))
  // Textes relus à chaque ouverture : l'éditeur n'est rempli qu'à ce moment-là
  const textesInitiaux = useMemo(
    () => (open ? lireTextesExport('chantier', affaire?.id) : TEXTES_VIDES),
    [open, affaire?.id]
  )
  const [textes, setTextes] = useState(textesInitiaux)
  const [textesVus, setTextesVus] = useState(textesInitiaux)
  if (textesVus !== textesInitiaux) {
    setTextesVus(textesInitiaux)
    setTextes(textesInitiaux)
  }

  useEffect(() => {
    if (!open) return
    setDateDebut(computed.debut)
    setDateFin(computed.fin)
    setExportColorMode(colorMode ?? 'lot')
    setExportViewMode(viewMode ?? 'day')
    setExportGroupMode(groupMode ?? 'lot')
    setExportDensity(densityFromRowHeight(rowHeight))
    setExportResume(resume)
    setExportLigneAvancement(ligneAvancement)
  }, [open, computed, colorMode, viewMode, groupMode, rowHeight, resume, ligneAvancement])

  const { totalDays, totalWeeks } = useMemo(() => {
    if (!dateDebut || !dateFin) return { totalDays: 0, totalWeeks: 0 }
    const d1 = parseDate(dateDebut)
    const d2 = parseDate(dateFin)
    const days = Math.max(0, Math.round((d2.getTime() - d1.getTime()) / (1000 * 3600 * 24)) + 1)
    return { totalDays: days, totalWeeks: Math.round(days / 7) }
  }, [dateDebut, dateFin])

  const tachesInPeriod = useMemo(() => {
    if (!dateDebut || !dateFin) return []
    const start = parseDate(dateDebut)
    const end = parseDate(dateFin)
    // Fins incluses : une tâche finie la veille de la plage n'y figure pas,
    // mais un délai ou un segment qui y déborde suffit à la garder.
    return tasks.filter(t =>
      intervallesTache(t, segments, periodes).some(({ debut, fin }) => debut <= end && fin >= start)
    )
  }, [tasks, segments, periodes, dateDebut, dateFin])

  const finalFormat = formatTab === 'standard'
    ? PAGE_FORMATS[fmtIdx]
    : { w: Math.max(100, Math.min(2000, customW)), h: Math.max(100, Math.min(2000, customH)) }

  useEffect(() => {
    if (headerLibre) return
    setHeaderDebut(dateDebut)
    setHeaderFin(dateFin)
  }, [dateDebut, dateFin, headerLibre])

  const isValid = !!dateDebut && !!dateFin && totalDays > 0

  const handleOrientationToggle = () => {
    setIsLandscape(v => !v)
    setCustomW(customH)
    setCustomH(customW)
  }

  // Vue Détail : ses lignes, réduites aux tâches de la période
  const lignesDetail = useMemo(() => {
    if (!detail) return null
    const gardees = new Set(tachesInPeriod.map((t) => t.id))
    return detail.lignes.filter((r) => r.type !== 'task-row' || gardees.has(r.task.id))
  }, [detail, tachesInPeriod])
  const resumeEffectif = exportResume && !detail

  // Mêmes paramètres pour l'aperçu et pour le PDF : ce qui se voit est ce
  // qui s'imprime
  const parametresPdf = useMemo(() => ({
    tasks: tachesInPeriod,
    lots,
    jalons,
    affaire,
    dateDebut,
    dateFin,
    headerDateDebut: headerDebut,
    headerDateFin: headerFin,
    largeurMm: finalFormat.w,
    hauteurMm: finalFormat.h,
    zones,
    colorMode: exportColorMode,
    viewMode: exportViewMode,
    segments,
    dependances,
    periodes,
    showDependances: exportDependances,
    groupMode: zones.length > 0 ? exportGroupMode : 'lot',
    density: exportDensity,
    texteEntete: textes.entete,
    textePied: textes.pied,
    uneFeuille,
    resume: resumeEffectif,
    ligneAvancement: exportLigneAvancement && !resumeEffectif,
    lignes: lignesDetail,
    titreDetail: detail?.titre ?? '',
  }), [
    tachesInPeriod, lots, jalons, affaire, dateDebut, dateFin, headerDebut, headerFin,
    finalFormat.w, finalFormat.h, zones, exportColorMode, exportViewMode, segments,
    dependances, periodes, exportDependances, exportGroupMode, exportDensity, textes, uneFeuille, resumeEffectif,
    exportLigneAvancement, lignesDetail, detail,
  ])

  const handleGenerate = () => {
    if (!isValid) return
    ecrireTextesExport('chantier', affaire?.id, textes)
    generatePlanningChantierPdf(parametresPdf)
    onClose()
  }

  if (!open) return null

  return (
    <div
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}
    >
      <div
        style={STYLE_FENETRE}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileDown size={16} style={{ color: '#E8602C' }} />
            <h2 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>Export PDF du planning</h2>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}>
            <X size={18} />
          </button>
        </div>

        <div style={STYLE_CORPS}>
        <div style={STYLE_REGLAGES}>

          {/* ── A) PÉRIODE ── */}
          <div>
            <label style={LABEL}>Période d'export</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'end' }}>
              <div>
                <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Du jour</span>
                <input
                  type="date" value={dateDebut}
                  onChange={e => setDateDebut(e.target.value)}
                  style={INPUT}
                />
              </div>
              <span style={{ fontSize: 13, color: '#9C9591', paddingBottom: 6 }}>→</span>
              <div>
                <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>au jour</span>
                <input
                  type="date" value={dateFin}
                  onChange={e => setDateFin(e.target.value)}
                  style={INPUT}
                />
              </div>
            </div>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6 }}>
              {totalDays > 0
                ? `${totalDays} jour${totalDays > 1 ? 's' : ''} · ${totalWeeks} semaine${totalWeeks > 1 ? 's' : ''}`
                : 'Période invalide'}
            </p>
          </div>

          {/* ── A2) PÉRIODE AFFICHÉE EN EN-TÊTE ── */}
          <div>
            <label style={LABEL}>Période affichée en en-tête</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 8, alignItems: 'end' }}>
              <div>
                <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Du</span>
                <input
                  type="date" value={headerDebut}
                  onChange={e => { setHeaderLibre(true); setHeaderDebut(e.target.value) }}
                  style={INPUT}
                />
              </div>
              <span style={{ fontSize: 13, color: '#9C9591', paddingBottom: 6 }}>→</span>
              <div>
                <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>au</span>
                <input
                  type="date" value={headerFin}
                  onChange={e => { setHeaderLibre(true); setHeaderFin(e.target.value) }}
                  style={INPUT}
                />
              </div>
            </div>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }}>
              Ces dates n'apparaissent que dans l'en-tête — elles ne modifient pas la plage imprimée.
              {headerLibre && (
                <button
                  type="button"
                  onClick={() => setHeaderLibre(false)}
                  style={{
                    marginLeft: 6, fontSize: 11, color: '#E8602C', background: 'none',
                    border: 'none', padding: 0, cursor: 'pointer', fontStyle: 'normal',
                  }}
                >
                  Reprendre la période d'export
                </button>
              )}
            </p>
          </div>

          {/* ── B) FORMAT DE PAGE ── */}
          <div>
            <label style={LABEL}>Format de page</label>
            <div style={{ display: 'flex', gap: 0, marginBottom: 12, border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, overflow: 'hidden' }}>
              {['standard', 'custom'].map(tab => (
                <button key={tab} type="button"
                  onClick={() => setFormatTab(tab)}
                  style={{
                    flex: 1, padding: '7px 12px', fontSize: 12, cursor: 'pointer', border: 'none',
                    backgroundColor: formatTab === tab ? '#FAF7F2' : 'white',
                    color: formatTab === tab ? '#1F1B17' : '#5E5854',
                    fontWeight: formatTab === tab ? 500 : 400,
                  }}
                >
                  {tab === 'standard' ? 'Format standard' : 'Dimensions personnalisées'}
                </button>
              ))}
            </div>

            {formatTab === 'standard' ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {PAGE_FORMATS.map((f, i) => (
                  <button key={i} type="button"
                    onClick={() => setFmtIdx(i)}
                    style={{
                      padding: '8px 6px', borderRadius: 3, cursor: 'pointer', textAlign: 'center',
                      border: fmtIdx === i ? '1.5px solid #E8602C' : '0.5px solid rgba(0,0,0,0.12)',
                      backgroundColor: fmtIdx === i ? 'rgba(232,96,44,0.10)' : '#FAFAF9',
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: fmtIdx === i ? 600 : 400, color: fmtIdx === i ? '#E8602C' : '#1F1B17' }}>{f.label}</div>
                    <div style={{ fontSize: 10, color: '#9C9591', marginTop: 2 }}>{f.w} × {f.h} mm</div>
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Largeur (mm)</span>
                    <input type="number" min={100} max={2000} value={customW}
                      onChange={e => setCustomW(Number(e.target.value))}
                      style={INPUT}
                    />
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Hauteur (mm)</span>
                    <input type="number" min={100} max={2000} value={customH}
                      onChange={e => setCustomH(Number(e.target.value))}
                      style={INPUT}
                    />
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12, color: '#374151' }}>
                  <input
                    type="checkbox"
                    checked={isLandscape}
                    onChange={handleOrientationToggle}
                    style={{ width: 14, height: 14, cursor: 'pointer', accentColor: '#E8602C' }}
                  />
                  Orientation paysage
                </label>
              </div>
            )}
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 8 }}>
              Page : {finalFormat.w} mm × {finalFormat.h} mm
            </p>
          </div>

          {/* ── B0) DÉTAIL OU RÉSUMÉ ── */}
          {detail ? (
          <div>
            <label style={LABEL}>Contenu</label>
            <p style={{ fontSize: 12, color: '#1F1B17' }}>Détail · {detail.titre}</p>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 4, fontStyle: 'italic' }}>
              Les tâches de la vue Détail et leurs sous-tâches.
            </p>
          </div>
          ) : (
          <div>
            <label style={LABEL}>Contenu</label>
            <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden' }}>
              {[
                { value: false, label: 'Détail des tâches' },
                { value: true, label: 'Résumé' },
              ].map((opt, idx) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setExportResume(opt.value)}
                  style={{
                    flex: 1, padding: '7px 0', fontSize: 12, border: 'none',
                    borderRight: idx === 0 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                    background: exportResume === opt.value ? '#E8602C' : 'transparent',
                    color: exportResume === opt.value ? 'white' : '#5E5854',
                    cursor: 'pointer', fontWeight: exportResume === opt.value ? 500 : 400,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }}>
              {exportResume
                ? `Une barre par ${zones.length > 0 && exportGroupMode === 'zone' ? 'zone' : 'lot'}, sur ses périodes d’activité. Pré-sélectionné selon l’écran.`
                : 'Toutes les tâches. Pré-sélectionné selon l’écran.'}
            </p>
          </div>
          )}

          {/* ── B1) NOMBRE DE FEUILLES ── */}
          <ChoixFeuilles uneFeuille={uneFeuille} onChange={setUneFeuille} />

          {/* ── B2) COULEURS ── */}
          <div style={{ marginBottom: 20 }}>
            <label style={{
              fontSize: 11, fontWeight: 500, color: '#9C9591',
              textTransform: 'uppercase', letterSpacing: '0.05em',
              display: 'block', marginBottom: 8,
            }}>
              Couleurs des barres
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { value: 'lot', label: 'Par lot' },
                { value: 'zone', label: 'Par zone' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setExportColorMode(opt.value)}
                  style={{
                    padding: '6px 14px',
                    fontSize: 12,
                    border: exportColorMode === opt.value ? '1.5px solid #E8602C' : '0.5px solid rgba(0,0,0,0.15)',
                    background: exportColorMode === opt.value ? '#FAF0EB' : 'transparent',
                    color: exportColorMode === opt.value ? '#E8602C' : '#5E5854',
                    cursor: 'pointer',
                    fontWeight: exportColorMode === opt.value ? 500 : 400,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {exportColorMode === 'zone' && zones.length === 0 && (
              <p style={{ fontSize: 11, color: '#B8412C', marginTop: 6 }}>
                Aucune zone définie — les barres seront affichées en gris.
              </p>
            )}
          </div>

          {/* ── B2bis) GROUPEMENT ── */}
          {zones.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <label style={{
                fontSize: 11, fontWeight: 500, color: '#9C9591',
                textTransform: 'uppercase', letterSpacing: '0.05em',
                display: 'block', marginBottom: 8,
              }}>
                Groupement
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                {[
                  { value: 'lot', label: 'Par lot' },
                  { value: 'zone', label: 'Par zone' },
                ].map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setExportGroupMode(opt.value)}
                    style={{
                      padding: '6px 14px',
                      fontSize: 12,
                      border: exportGroupMode === opt.value ? '1.5px solid #E8602C' : '0.5px solid rgba(0,0,0,0.15)',
                      background: exportGroupMode === opt.value ? '#FAF0EB' : 'transparent',
                      color: exportGroupMode === opt.value ? '#E8602C' : '#5E5854',
                      cursor: 'pointer',
                      fontWeight: exportGroupMode === opt.value ? 500 : 400,
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }}>
                Pré-sélectionné selon le groupement actif.
              </p>
            </div>
          )}

          {/* ── B3) GRANULARITÉ ── */}
          <div style={{ marginBottom: 20 }}>
            <label style={{
              fontSize: 11, fontWeight: 500, color: '#9C9591',
              textTransform: 'uppercase', letterSpacing: '0.05em',
              display: 'block', marginBottom: 8,
            }}>
              Granularité du planning
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { value: 'day', label: 'Jours' },
                { value: 'week', label: 'Semaines' },
                { value: 'month', label: 'Mois' },
              ].map(opt => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setExportViewMode(opt.value)}
                  style={{
                    padding: '6px 14px',
                    fontSize: 12,
                    border: exportViewMode === opt.value ? '1.5px solid #E8602C' : '0.5px solid rgba(0,0,0,0.15)',
                    background: exportViewMode === opt.value ? '#FAF0EB' : 'transparent',
                    color: exportViewMode === opt.value ? '#E8602C' : '#5E5854',
                    cursor: 'pointer',
                    fontWeight: exportViewMode === opt.value ? 500 : 400,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }}>
              Pré-sélectionné selon la vue active.
            </p>

            <label style={{
              display: 'flex', alignItems: 'center', gap: 8, fontSize: 12,
              cursor: 'pointer', color: '#5E5854', marginTop: 12,
            }}>
              <input
                type="checkbox"
                checked={exportDependances}
                onChange={e => setExportDependances(e.target.checked)}
                style={{ width: 14, height: 14, cursor: 'pointer', accentColor: '#E8602C' }}
              />
              Afficher les chemins critiques
            </label>

            <label style={{
              display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginTop: 8,
              cursor: resumeEffectif ? 'default' : 'pointer',
              color: resumeEffectif ? '#C9C4C0' : '#5E5854',
            }}>
              <input
                type="checkbox"
                checked={exportLigneAvancement && !resumeEffectif}
                disabled={resumeEffectif}
                onChange={e => setExportLigneAvancement(e.target.checked)}
                style={{ width: 14, height: 14, cursor: resumeEffectif ? 'default' : 'pointer', accentColor: COULEUR_LIGNE_AVANCEMENT }}
              />
              Afficher la ligne d’avancement{resumeEffectif ? ' (détail des tâches seulement)' : ''}
            </label>
          </div>

          {/* ── B4) HAUTEUR DES LIGNES ── */}
          <div style={{ marginBottom: 20 }}>
            <label style={{
              fontSize: 11, fontWeight: 500, color: '#9C9591',
              textTransform: 'uppercase', letterSpacing: '0.05em',
              display: 'block', marginBottom: 8,
            }}>
              Hauteur des lignes
            </label>
            <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden' }}>
              {DENSITY_OPTIONS.map((opt, idx) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setExportDensity(opt.value)}
                  style={{
                    flex: 1, padding: '6px 0', fontSize: 12, border: 'none',
                    borderRight: idx < DENSITY_OPTIONS.length - 1 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
                    background: exportDensity === opt.value ? '#E8602C' : 'transparent',
                    color: exportDensity === opt.value ? 'white' : '#5E5854',
                    cursor: 'pointer',
                    fontWeight: exportDensity === opt.value ? 500 : 400,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }}>
              Pré-sélectionnée selon la densité affichée à l'écran.
            </p>
          </div>

          {/* ── B5) TEXTES ── */}
          <SectionTextesPdf initiaux={textesInitiaux} textes={textes} onChange={setTextes} />

          {/* ── C) RÉSUMÉ ── */}
          <div style={{ borderRadius: 2, backgroundColor: '#FAF7F2', border: '0.5px solid rgba(0,0,0,0.08)', padding: '12px 16px' }}>
            <p style={{ fontSize: 12, color: '#1F1B17', fontWeight: 500, marginBottom: 4 }}>Récapitulatif</p>
            <p style={{ fontSize: 11, color: '#5E5854', lineHeight: 1.7 }}>
              {tachesInPeriod.length} tâche{tachesInPeriod.length > 1 ? 's' : ''} sur la période sélectionnée
              {' · '}
              {exportGroupMode === 'zone' && zones.length > 0
                ? `${zones.length} zone${zones.length > 1 ? 's' : ''}`
                : `${lots.length} lot${lots.length > 1 ? 's' : ''}`}
              <br />
              {exportGroupMode === 'zone' && zones.length > 0
                ? `Zones : ${zones.map(z => z.nom).join(', ')}`
                : `Lots inclus : ${lots.length > 0 ? lots.map(l => l.nom).join(', ') : '—'}`}
              <br />
              Format : {finalFormat.w} mm × {finalFormat.h} mm
              {' · '}
              {DENSITY_OPTIONS.find(o => o.value === exportDensity)?.label}
              <br />
              <span style={{ color: '#9C9591', fontSize: 10 }}>
                {uneFeuille
                  ? 'Tout le planning est réduit pour tenir sur une seule feuille.'
                  : 'Le planning est réduit à la largeur de la feuille et continue sur les feuilles suivantes.'}
              </span>
            </p>
          </div>

        </div>

        <div style={STYLE_COLONNE_APERCU}>
          <ApercuPlanning
            parametres={parametresPdf}
            construire={htmlApercuChantier}
            valide={isValid}
          />
        </div>
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 22, paddingTop: 16, borderTop: '0.5px solid rgba(0,0,0,0.08)' }}>
          <button style={BTN} onClick={onClose}><X size={13} /> Annuler</button>
          {onExportExcel && (
            <button
              style={{ ...BTN, marginRight: 'auto' }}
              onClick={() => {
                onExportExcel({
                  density: exportDensity, dateDebut, dateFin, tasks: tachesInPeriod,
                  viewMode: exportViewMode, colorMode: exportColorMode,
                  groupMode: zones.length > 0 ? exportGroupMode : 'lot',
                  resume: resumeEffectif,
                  lignes: lignesDetail,
                })
                onClose()
              }}
              title="Exporter le tableau avec la période et les options choisies"
            >
              <FileDown size={13} /> Excel
            </button>
          )}
          <button
            style={{ ...BTN_PRIMARY, opacity: isValid ? 1 : 0.5 }}
            onClick={handleGenerate}
            disabled={!isValid}
          >
            <FileDown size={13} /> Générer le PDF
          </button>
        </div>
      </div>
    </div>
  )
}
