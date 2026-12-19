import { useEffect, useMemo, useState } from 'react'
import { FileDown, FileSpreadsheet, X } from 'lucide-react'
import { SectionTextesPdf } from '../../../shared/planning/export/SectionTextesPdf'
import { ApercuPlanning } from '../../../shared/planning/export/ApercuPlanning'
import {
  STYLE_FENETRE, STYLE_CORPS, STYLE_REGLAGES, STYLE_COLONNE_APERCU,
} from '../../../shared/planning/export/styleFenetreExport'
import { lireTextesExport, ecrireTextesExport } from '../../../shared/planning/export/textesExport'
import {
  ONGLETS_PDF, OPTIONS_PDF, OPTIONS_DEFAUT, ongletsRetenus, htmlApercuFinancier, imprimerSuiviFinancier,
} from './exportFinancierPdf'
import { CATEGORIES, CATEGORIES_FINANCIER } from './categoriesFinancier'

// Ce qui se regroupe ou se sépare : les trois catégories ensemble, chacune, la
// rangée « toutes catégories » sous le total, et le %. Dans une colonne
// unique, les réglages par catégorie n'ont plus d'objet.
const REGLAGES_COLONNES = [
  { cle: 'unique', libelle: 'Les trois catégories', choix: ['Séparées', 'Une seule colonne'] },
  ...CATEGORIES_FINANCIER.map(cle => ({ cle, libelle: CATEGORIES[cle].entete })),
  { cle: 'cumul', libelle: 'Toutes catégories (sous le total)' },
  { cle: 'pct', libelle: '% du marché' },
]

// ─── Fenêtre d'export PDF du suivi financier du chantier ────────────────────
//
// Comme celle des plannings : réglages à gauche, aperçu à droite refait
// 450 ms après le dernier réglage — la même page que celle qui s'imprime.
// Onglets cochés, une feuille pour tout ou une par onglet, format, et
// informations affichées. Chaque feuille est réduite pour que ses tableaux
// y tiennent entiers. Réglages retenus par affaire sur l'appareil.

const VERT = '#2A8A4E'
const LABEL = {
  fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
  letterSpacing: '0.06em', color: '#9C9591', display: 'block', marginBottom: 5,
}
const AIDE = { fontSize: 11, color: '#9C9591', marginTop: 6, fontStyle: 'italic' }
const INPUT = {
  height: 34, minHeight: 0, padding: '0 10px', borderRadius: 3, fontSize: 12,
  border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: '#FAFAF9', outline: 'none',
  boxSizing: 'border-box', color: '#1F1B17', width: '100%',
}
const BTN = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  padding: '8px 14px', borderRadius: 2, fontSize: 12, cursor: 'pointer',
  border: '0.5px solid rgba(0,0,0,0.15)', backgroundColor: 'white', color: '#374151',
}
const BTN_PRIMARY = { ...BTN, backgroundColor: VERT, color: 'white', border: 'none', fontWeight: 500 }
const CASE = { width: 14, height: 14, minHeight: 0, cursor: 'pointer', accentColor: VERT, flexShrink: 0, marginTop: 1 }

const FORMATS = [
  { label: 'A4 Portrait', w: 210, h: 297 },
  { label: 'A4 Paysage', w: 297, h: 210 },
  { label: 'A3 Portrait', w: 297, h: 420 },
  { label: 'A3 Paysage', w: 420, h: 297 },
  { label: 'A2 Paysage', w: 594, h: 420 },
  { label: 'A1 Paysage', w: 841, h: 594 },
]

const DEFAUTS = {
  onglets: { marches: true, situations: true, fin: true },
  uneFeuille: false,
  fmtIdx: 3,
  perso: false,
  largeur: 420,
  hauteur: 297,
  options: OPTIONS_DEFAUT,
}

const cle = (affaireId) => `jga.financier-export.${affaireId ?? 'sans-affaire'}`

function lireReglages(affaireId) {
  try {
    const lu = JSON.parse(localStorage.getItem(cle(affaireId)) ?? '{}')
    return {
      onglets: { ...DEFAUTS.onglets, ...(lu.onglets ?? {}) },
      uneFeuille: typeof lu.uneFeuille === 'boolean' ? lu.uneFeuille : DEFAUTS.uneFeuille,
      fmtIdx: Number.isInteger(lu.fmtIdx) && FORMATS[lu.fmtIdx] ? lu.fmtIdx : DEFAUTS.fmtIdx,
      perso: !!lu.perso,
      largeur: Number(lu.largeur) || DEFAUTS.largeur,
      hauteur: Number(lu.hauteur) || DEFAUTS.hauteur,
      options: { ...OPTIONS_DEFAUT, ...(lu.options ?? {}) },
    }
  } catch {
    return DEFAUTS
  }
}

function ecrireReglages(affaireId, reglages) {
  try { localStorage.setItem(cle(affaireId), JSON.stringify(reglages)) } catch { /* navigation privée */ }
}

function Coche({ coche, onChange, libelle, aide, desactive }) {
  return (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, color: desactive ? '#C4BEB8' : '#374151', cursor: desactive ? 'default' : 'pointer' }}>
      <input type="checkbox" checked={coche} disabled={desactive} onChange={e => onChange(e.target.checked)} style={CASE} />
      <span>
        {libelle}
        {aide && <span style={{ display: 'block', fontSize: 11, color: '#9C9591' }}>{aide}</span>}
      </span>
    </label>
  )
}

function Bascule({ options, valeur, onChange }) {
  return (
    <div style={{ display: 'flex', border: '0.5px solid rgba(0,0,0,0.15)', overflow: 'hidden' }}>
      {options.map((opt, idx) => {
        const actif = valeur === opt.valeur
        return (
          <button key={opt.label} type="button" onClick={() => onChange(opt.valeur)}
            style={{
              flex: 1, padding: '7px 0', fontSize: 12, border: 'none',
              borderRight: idx < options.length - 1 ? '0.5px solid rgba(0,0,0,0.15)' : 'none',
              background: actif ? VERT : 'transparent', color: actif ? 'white' : '#5E5854',
              cursor: 'pointer', fontWeight: actif ? 500 : 400,
            }}>
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

const TEXTES_VIDES = { entete: '', pied: '' }

export function ExportFinancierModal({ open, onClose, affaire, tableau, suivi, situationsDisponibles, regroupees = {}, onBasculerRegroupement, onExportExcel }) {
  const affaireId = affaire?.id
  const initiaux = useMemo(() => (open ? lireReglages(affaireId) : DEFAUTS), [open, affaireId])
  const [reglages, setReglages] = useState(initiaux)
  const [vus, setVus] = useState(initiaux)
  if (vus !== initiaux) { setVus(initiaux); setReglages(initiaux) }

  const textesInitiaux = useMemo(() => (open ? lireTextesExport('financier', affaireId) : TEXTES_VIDES), [open, affaireId])
  const [textes, setTextes] = useState(textesInitiaux)
  const [textesVus, setTextesVus] = useState(textesInitiaux)
  if (textesVus !== textesInitiaux) { setTextesVus(textesInitiaux); setTextes(textesInitiaux) }

  // Échap ferme, comme ✕ et Annuler (jamais un clic à côté)
  useEffect(() => {
    if (!open) return
    const surTouche = (ev) => { if (ev.key === 'Escape') onClose() }
    window.addEventListener('keydown', surTouche)
    return () => window.removeEventListener('keydown', surTouche)
  }, [open, onClose])

  const modifier = (champs) => setReglages(r => ({ ...r, ...champs }))
  const { onglets, uneFeuille, fmtIdx, perso, largeur, hauteur, options } = reglages
  const format = perso
    ? { w: Math.max(100, Math.min(2000, Number(largeur) || 0)), h: Math.max(100, Math.min(2000, Number(hauteur) || 0)) }
    : FORMATS[fmtIdx]
  const retenus = ongletsRetenus(onglets, { situationsDisponibles })
  const valide = retenus.length > 0

  // Mêmes paramètres pour l'aperçu et pour le PDF : ce qui se voit est ce
  // qui s'imprime
  const parametres = useMemo(() => ({
    affaire, tableau, suivi, onglets, uneFeuille, options, situationsDisponibles, regroupees,
    largeurMm: format.w, hauteurMm: format.h,
    texteEntete: textes.entete, textePied: textes.pied,
  }), [affaire, tableau, suivi, onglets, uneFeuille, options, situationsDisponibles, regroupees, format.w, format.h, textes])

  if (!open) return null

  const generer = () => {
    if (!valide) return
    ecrireReglages(affaireId, reglages)
    ecrireTextesExport('financier', affaireId, textes)
    imprimerSuiviFinancier(parametres)
    onClose()
  }

  const plusieurs = retenus.length > 1

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div role="dialog" aria-label="Export PDF du suivi financier" style={STYLE_FENETRE}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileDown size={16} style={{ color: VERT }} />
            <h2 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>Export PDF du suivi financier</h2>
          </div>
          <button type="button" onClick={onClose} title="Fermer (Échap)" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591' }}>
            <X size={18} />
          </button>
        </div>

        <div style={STYLE_CORPS}>
          <div style={STYLE_REGLAGES}>

            <div>
              <label style={LABEL}>Onglets à exporter</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {ONGLETS_PDF.map(o => {
                  const indisponible = o.id !== 'marches' && !situationsDisponibles
                  return (
                    <Coche key={o.id} libelle={o.libelle}
                      coche={!!onglets[o.id] && !indisponible} desactive={indisponible}
                      aide={indisponible ? 'Demande la migration 086' : null}
                      onChange={(v) => modifier({ onglets: { ...onglets, [o.id]: v } })} />
                  )
                })}
              </div>
              {!valide && <p style={{ ...AIDE, color: '#B8412C', fontStyle: 'normal' }}>Cochez au moins un onglet.</p>}
            </div>

            <div>
              <label style={LABEL}>Mise en page</label>
              <Bascule valeur={uneFeuille} onChange={(v) => modifier({ uneFeuille: v })}
                options={[{ valeur: true, label: 'Une seule feuille' }, { valeur: false, label: 'Une feuille par onglet' }]} />
              <p style={AIDE}>
                {uneFeuille
                  ? `${plusieurs ? 'Les onglets cochés se suivent' : 'L’onglet tient'} sur une feuille, réduit${plusieurs ? 's' : ''} à l’échelle s’il le faut.`
                  : `${retenus.length || 'Aucune'} feuille${retenus.length > 1 ? 's' : ''}, une par onglet ; chacune est réduite pour que son tableau y tienne entier.`}
              </p>
            </div>

            <div>
              <label style={LABEL}>Format de page</label>
              <div style={{ display: 'flex', marginBottom: 12, border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, overflow: 'hidden' }}>
                {[[false, 'Format standard'], [true, 'Dimensions personnalisées']].map(([valeur, libelle]) => (
                  <button key={libelle} type="button" onClick={() => modifier({ perso: valeur })}
                    style={{
                      flex: 1, padding: '7px 12px', fontSize: 12, cursor: 'pointer', border: 'none',
                      backgroundColor: perso === valeur ? '#FAF7F2' : 'white',
                      color: perso === valeur ? '#1F1B17' : '#5E5854', fontWeight: perso === valeur ? 500 : 400,
                    }}>
                    {libelle}
                  </button>
                ))}
              </div>
              {!perso ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  {FORMATS.map((f, i) => (
                    <button key={f.label} type="button" onClick={() => modifier({ fmtIdx: i })}
                      style={{
                        padding: '8px 6px', borderRadius: 3, cursor: 'pointer', textAlign: 'center',
                        border: fmtIdx === i ? `1.5px solid ${VERT}` : '0.5px solid rgba(0,0,0,0.12)',
                        backgroundColor: fmtIdx === i ? 'rgba(42,138,78,0.10)' : '#FAFAF9',
                      }}>
                      <div style={{ fontSize: 12, fontWeight: fmtIdx === i ? 600 : 400, color: fmtIdx === i ? VERT : '#1F1B17' }}>{f.label}</div>
                      <div style={{ fontSize: 10, color: '#9C9591', marginTop: 2 }}>{f.w} × {f.h} mm</div>
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'end' }}>
                  <div>
                    <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Largeur (mm)</span>
                    <input type="number" min={100} max={2000} value={largeur} onChange={e => modifier({ largeur: e.target.value })} style={INPUT} />
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: '#9C9591', display: 'block', marginBottom: 4 }}>Hauteur (mm)</span>
                    <input type="number" min={100} max={2000} value={hauteur} onChange={e => modifier({ hauteur: e.target.value })} style={INPUT} />
                  </div>
                  <button type="button" onClick={() => modifier({ largeur: hauteur, hauteur: largeur })} style={{ ...BTN, padding: '8px 10px' }} title="Échanger largeur et hauteur">
                    Pivoter
                  </button>
                </div>
              )}
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 8 }}>Page : {format.w} mm × {format.h} mm</p>
            </div>

            <div>
              <label style={LABEL}>Informations affichées</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {OPTIONS_PDF.map(o => (
                  <Coche key={o.id} libelle={o.libelle} aide={o.aide}
                    coche={!!options[o.id]}
                    desactive={['refuses', 'detailDevis'].includes(o.id) && !options.detailLignes}
                    onChange={(v) => modifier({ options: { ...options, [o.id]: v } })} />
                ))}
              </div>
            </div>

            {/* Même réglage que les boutons des titres du tableau : le changer
                ici change aussi l'écran */}
            {onglets.marches && onBasculerRegroupement && (
              <div>
                <label style={LABEL}>Plus-values et moins-values</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {REGLAGES_COLONNES.filter(({ cle }) => !regroupees.unique || ['unique', 'pct'].includes(cle)).map(({ cle, libelle, choix }) => (
                    <div key={cle} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: '#374151' }}>
                      <span style={{ flex: 1 }}>{libelle}</span>
                      <div style={{ width: 210, flexShrink: 0 }}>
                        <Bascule valeur={!!regroupees[cle]} onChange={(v) => { if (v !== !!regroupees[cle]) onBasculerRegroupement(cle) }}
                          options={[{ valeur: false, label: choix?.[0] ?? '+ et − séparés' }, { valeur: true, label: choix?.[1] ?? (cle === 'cumul' ? 'Un montant' : 'Une colonne') }]} />
                      </div>
                    </div>
                  ))}
                </div>
                <p style={AIDE}>Le même réglage que les boutons du tableau (à côté des titres et du total).</p>
              </div>
            )}

            <SectionTextesPdf initiaux={textesInitiaux} textes={textes} onChange={setTextes}
              libellePied="Sous les tableaux"
              exempleEntete="Ex. : Situation arrêtée au 30 novembre"
              exemplePied="Ex. : Montants à confirmer après la réception des DGD" />
          </div>

          <div style={STYLE_COLONNE_APERCU}>
            <ApercuPlanning parametres={parametres} construire={htmlApercuFinancier} valide={valide}
              messageInvalide="Cochez au moins un onglet." />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 22, paddingTop: 16, borderTop: '0.5px solid rgba(0,0,0,0.08)' }}>
          <button type="button" style={BTN} onClick={onClose}><X size={13} /> Annuler</button>
          {onExportExcel && (
            <button type="button" style={{ ...BTN, marginRight: 'auto' }} onClick={onExportExcel}
              title="Tableau au format de l'agence, à envoyer au maître d'ouvrage">
              <FileSpreadsheet size={13} /> Excel
            </button>
          )}
          <button type="button" style={{ ...BTN_PRIMARY, opacity: valide ? 1 : 0.5 }} onClick={generer} disabled={!valide}>
            <FileDown size={13} /> Générer le PDF
          </button>
        </div>
      </div>
    </div>
  )
}
