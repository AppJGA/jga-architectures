import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useOuvertureRecherche } from '../../../shared/recherche/useOuvertureRecherche'
import { Plus, Pencil, Trash2, FileDown, X, AlertTriangle, FileSpreadsheet, ChevronDown, Check, ListFilter, FileText, Paperclip, Undo2, Landmark, ListPlus, ChevronsLeftRight, ChevronsRightLeft } from 'lucide-react'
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
import { libelleAnnulation } from './annulationLogique'
import { numeroLot, libelleNumeroLot } from '../../../shared/lots/numeroLot'
import { formatEurosCentimes } from '../../../shared/montants'
import { libelleTva, formatPourcent } from './situationsLogique'
import { OngletSituations } from './OngletSituations'
import { OngletFinChantier } from './OngletFinChantier'
import { exporterSuiviFinancierExcel } from './exportFinancierExcel'
import { ExportFinancierModal } from './ExportFinancierModal'
import { VisionneuseDevis } from './VisionneuseDevis'
import { refusDevis } from './devisLogique'
import { margeAdmissible, margeModifiable, depasseMarge, lotDepasseMarge, lotsAuDelaDeLaMarge, libelleMarge, MENTION_PREFECTURE } from './margeLogique'
import { ModaleMarge } from './ModaleMarge'
import { CATEGORIES_FINANCIER, ligneComptee, plusMoinsValues, montantsDepuisParts, etatMontantsInitial, saisirMontant, colonnesTravaux, montantsCase, lireRegroupement, cumulPlusMoins, pourcentsPlusMoins, resteAFaire, libellesResteAFaire } from './tableauLogique'
import { CATEGORIES as CAT, STATUTS as STATUT, ROUGE_PLUS, VERT_MOINS, couleurSens } from './categoriesFinancier'
import { detailLigne, saisieDepuisDetail, postesDepuisMontants, lireSaisieDetail } from './detailDevisLogique'
import { DetailDevis } from './DetailDevis'

// ─── Constantes ───────────────────────────────────────────────────────────────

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

// Flex widths partagés. `des` : lot, entreprise et désignation, dans la même
// colonne (demande de l'agence, 2026-12-19) ; `pm` : une colonne plus-value ou
// moins-value d'une catégorie ; `net` : une catégorie regroupée ; `unique` :
// les trois catégories ensemble
const C = { des: 3.6, statut: 1.4, pm: 1.2, net: 1.5, unique: 1.9, ht: 1.5, pct: 0.95, ttc: 1.5, act: 0.5 }

// Catégories regroupées en une colonne, réglées par le bouton de leur titre
// et retenues par affaire sur l'appareil ; le PDF suit le même réglage
const cleRegroupement = (affaireId) => `jga.financier-colonnes.${affaireId ?? 'sans-affaire'}`
function lireRegroupementLocal(affaireId) {
  try { return lireRegroupement(JSON.parse(localStorage.getItem(cleRegroupement(affaireId)) ?? '{}')) } catch { return lireRegroupement({}) }
}
function ecrireRegroupementLocal(affaireId, regroupees) {
  try { localStorage.setItem(cleRegroupement(affaireId), JSON.stringify(regroupees)) } catch { /* navigation privée */ }
}

// Les colonnes des travaux supplémentaires et celles du %, lues par toutes
// les rangées du tableau sans passer de rangée en rangée
const ColonnesTravaux = createContext({ colonnes: colonnesTravaux({}), pctSepare: false })

// Une seule grille pour toutes les rangées (titres, marché, lignes,
// sous-totaux, total) : des colonnes en proportions souples se décalaient
// d'une rangée à l'autre selon leur contenu (retrait du sous-total, ligne qui
// réunit deux colonnes). `minmax(0, …)` : un contenu long ne pousse jamais
// sa colonne.
const ECART_COLONNES = 4
function useGrille() {
  const { colonnes, pctSepare } = useContext(ColonnesTravaux)
  const largeurs = [C.des, C.statut, ...colonnes.map(c => C[c.sens] ?? C.pm), C.ht, ...(pctSepare ? [C.pct, C.pct] : [C.pct]), C.ttc, C.act]
  return {
    display: 'grid', alignItems: 'center', columnGap: ECART_COLONNES,
    gridTemplateColumns: largeurs.map(f => `minmax(0, ${f}fr)`).join(' '),
  }
}

// Marge de chaque côté du contenu, la même pour toutes les rangées : 6 px de
// la liste + 14 px de la carte d'un lot. La place de la barre de défilement
// est réservée sur l'en-tête et le total comme sur la liste (`stable`), pour
// que les trois aient la même largeur utile.
const MARGE_TABLEAU = 20
const GOUTTIERE = { overflow: 'hidden', scrollbarGutter: 'stable' }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function euro(v) {
  if (v == null || v === 0) return null
  return formatEurosCentimes(v)
}

function pct(v) {
  if (v == null) return null
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(1).replace('.', ',')} %`
}

// Orange réservé au dépassement de la marge admissible (demande de
// l'agence) : en deçà, une plus-value garde une teinte neutre.
const ORANGE_MARGE = '#E8602C'
function colorDelta(v, marge) {
  if (v < 0) return VERT_MOINS
  if (depasseMarge(v, marge)) return ORANGE_MARGE
  return '#5E5854'
}

function texteDepassement(pctLot, marge) {
  return `Plus-values : ${pct(pctLot)} du marché, au-delà des ${libelleMarge(marge)} admis. ${MENTION_PREFECTURE}.`
}

// Le % d'un lot ou du chantier ; au-delà de la marge, orange avec le
// symbole de la préfecture
function PourcentMarge({ valeur, marge, taille = 12 }) {
  if (!valeur) return '—'
  const depasse = depasseMarge(valeur, marge)
  return (
    <span title={depasse ? texteDepassement(valeur, marge) : marge != null ? `Marge admissible : ${libelleMarge(marge)}` : undefined}
      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, color: colorDelta(valeur, marge), fontWeight: depasse ? 600 : undefined, whiteSpace: 'nowrap' }}>
      {depasse && <Landmark size={taille} strokeWidth={2.2} />}
      {pct(valeur)}
    </span>
  )
}

function MentionPrefecture({ lot, marge }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 14px 6px 32px', backgroundColor: '#FFF4EC', borderTop: '0.5px solid rgba(232,96,44,0.25)', fontSize: 11.5, color: '#9A3412' }}>
      <Landmark size={13} strokeWidth={2.2} style={{ flexShrink: 0, color: ORANGE_MARGE }} />
      <span style={{ fontWeight: 600 }}>{MENTION_PREFECTURE}</span>
      <span style={{ color: '#B45309' }}>— plus-values à {pct(lot.delta_pct)} du marché, pour {libelleMarge(marge)} admis</span>
    </div>
  )
}

// Un montant de travaux supplémentaires : rouge gras en plus, vert gras en
// moins, sur le fond de sa catégorie ; `mention` l'écrit en toutes lettres
// quand les trois catégories partagent la colonne
function MontantTravaux({ v, cat, taille = 12, attenue = false, barre = false, mention = false }) {
  const c = CAT[cat]
  return (
    <span title={c ? `${c.label} : ${v > 0 ? 'plus-value' : 'moins-value'}` : undefined} style={{
      display: 'flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: 6,
      padding: '2px 6px', borderRadius: 2, lineHeight: 1.35, backgroundColor: c ? c.fond : 'transparent',
    }}>
      {mention && c && <span style={{ fontSize: 9.5, fontWeight: 500, color: c.texte, marginRight: 'auto' }}>{c.court}</span>}
      <span style={{ fontSize: taille, fontWeight: 700, color: attenue ? '#9C9591' : couleurSens(v), textDecoration: barre ? 'line-through' : 'none' }}>
        {v > 0 ? '+' : ''}{euro(v)}
      </span>
    </span>
  )
}

// Les cases des travaux supplémentaires : la colonne unique, ou les colonnes
// de chaque catégorie (plus et moins, ou leur net). Une case vide le reste :
// les tirets de toutes les catégories noyaient le montant (remarque des
// collaborateurs, 2026-12-19). `total` : la colonne unique ne dit que le net.
function CasesPlusMoins({ pm, taille = 12, attenue = false, barre = false, total = false }) {
  const { colonnes } = useContext(ColonnesTravaux)
  return colonnes.map(colonne => (
    <div key={`${colonne.cat}-${colonne.sens}`} style={{ minWidth: 0, textAlign: 'right', whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column', gap: 2 }}>
      {montantsCase(pm, colonne, { total }).map(({ cat, v }) => (
        <MontantTravaux key={`${cat}-${v > 0}`} v={v} cat={cat} taille={taille} attenue={attenue} barre={barre} mention={colonne.sens === 'unique'} />
      ))}
    </div>
  ))
}

// Le % du marché : une colonne (le net, avec l'alerte de la marge) ou deux,
// plus-values et moins-values (demande de l'agence, 2026-12-18, comme les
// catégories). La marge de préfecture se compare toujours au net : séparé,
// le dépassement reste signalé par la rangée sous le lot.
function CasesPourcent({ pm, marche = 0, marge, taille = 12, gras = false, base = false, vide = false }) {
  const { pctSepare } = useContext(ColonnesTravaux)
  const style = { minWidth: 0, textAlign: 'right', fontSize: taille, fontWeight: gras ? 500 : 400, whiteSpace: 'nowrap' }
  if (base) return <div style={{ ...style, gridColumn: pctSepare ? 'span 2' : undefined, color: 'var(--jga-beige)' }}>base</div>
  if (vide) return pctSepare ? <><div /><div /></> : <div />
  const p = pourcentsPlusMoins(pm, marche)
  if (!pctSepare) return <div style={style}>{marche > 0 ? <PourcentMarge valeur={p.net} marge={marge} taille={taille} /> : '—'}</div>
  const tiret = <span style={{ color: 'rgba(0,0,0,0.15)' }}>—</span>
  return (
    <>
      <div style={{ ...style, color: ROUGE_PLUS }}>{p.plus ? pct(p.plus) : tiret}</div>
      <div style={{ ...style, color: VERT_MOINS }}>{p.moins ? pct(p.moins) : tiret}</div>
    </>
  )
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
  const grille = useGrille()
  return (
    <div style={{
      ...grille,
      padding: '7px 14px', backgroundColor: bg,
      borderTop: border ? '0.5px solid rgba(0,0,0,0.06)' : 'none',
      ...style,
    }}>
      {children}
    </div>
  )
}

function Cel({ right, bold, color, muted, children, indent, clip }) {
  return (
    <div style={{
      minWidth: 0,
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
  // Un même devis peut porter une plus-value et une moins-value ; on saisit
  // deux montants parmi plus-value, moins-value et net, le troisième se
  // calcule (`saisirMontant`). La ligne garde le net (`montantsDepuisParts`).
  const [saisieMontants, setSaisieMontants] = useState(() => etatMontantsInitial(editingLigne))
  // Détail du devis, poste par poste (migration 099) : vide, le montant se
  // saisit globalement ; rempli, il se calcule
  const [postes, setPostes] = useState(() => saisieDepuisDetail(editingLigne))
  const [erreurEnregistrement, setErreurEnregistrement] = useState(null)
  const [statut, setStatut] = useState(editingLigne?.statut ?? 'en_attente')
  const [reference, setReference] = useState(editingLigne?.reference ?? '')
  const [dateDevis, setDateDevis] = useState(editingLigne?.date_devis ?? '')
  const [numeroAvenant, setNumeroAvenant] = useState(editingLigne?.numero_avenant ?? '')
  const [commentaire, setCommentaire] = useState(editingLigne?.commentaire ?? '')
  // PDF du devis : choisi ici, envoyé une fois la ligne enregistrée
  const [fichierDevis, setFichierDevis] = useState(null)
  const [retirerDevis, setRetirerDevis] = useState(false)
  const [refusFichier, setRefusFichier] = useState(null)
  const choixDevis = useRef(null)
  const devisActuel = editingLigne?.devis_chemin && !retirerDevis ? (editingLigne.devis_nom || 'devis.pdf') : null
  const [saving, setSaving] = useState(false)

  const detaille = postes.length > 0
  const saisieDetail = detaille ? lireSaisieDetail(postes, categorie) : null
  const montants = detaille
    ? montantsDepuisParts(saisieDetail.totaux.plus, saisieDetail.totaux.moins)
    : montantsDepuisParts(saisieMontants.plus, saisieMontants.moins)
  const computedTtc = montants.montant_ht * (tva ?? 1.20)
  const deuxParts = montants.moins_value_ht != null
  const montantPret = detaille ? !saisieDetail.erreur : !saisieMontants.vide && !saisieMontants.erreur
  const canSave = intitule.trim() && montantPret && lotId
  // Sans poste, on revient au montant global, tel que le détail le donnait
  const changerPostes = (liste) => {
    if (liste.length === 0) setSaisieMontants(etatMontantsInitial(montants))
    setPostes(liste)
  }

  const handleSubmit = async () => {
    if (!canSave) return
    setSaving(true)
    setErreurEnregistrement(null)
    // Une ligne d'un seul côté n'envoie pas la colonne de la 092 : elle
    // s'enregistre aussi sur une base qui ne l'a pas encore
    const { error } = await onSave({
      lot_id: lotId, categorie, intitule: intitule.trim(), montant_ht: montants.montant_ht, statut,
      ...(deuxParts || editingLigne?.moins_value_ht != null ? { moins_value_ht: montants.moins_value_ht } : {}),
      // Envoyé seulement s'il y en a un, ou pour en effacer un : sans la 099,
      // une ligne non détaillée s'enregistre comme avant
      ...(detaille ? { detail: saisieDetail.detail } : editingLigne?.detail ? { detail: null } : {}),
      reference: reference.trim() || null,
      date_devis: dateDevis || null,
      numero_avenant: String(numeroAvenant).trim() || null,
      commentaire: commentaire.trim() || null,
    }, { fichierDevis, retirerDevis }) ?? {}
    setSaving(false)
    if (error) setErreurEnregistrement(error.message ?? String(error))
  }

  const choisirDevis = (f) => {
    const refus = refusDevis(f)
    setRefusFichier(refus)
    if (!refus) { setFichierDevis(f); setRetirerDevis(false) }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div style={{ backgroundColor: 'white', borderRadius: 0, padding: 28, width: '100%', maxWidth: detaille ? 640 : 500, maxHeight: '90vh', overflowY: 'auto' }}>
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
                    border: `1.5px solid ${categorie === key ? cfg.texte : 'rgba(0,0,0,0.1)'}`,
                    backgroundColor: categorie === key ? cfg.fond : 'transparent',
                    fontSize: 11, fontWeight: 500,
                    color: categorie === key ? cfg.texte : '#5E5854',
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

          {/* Montants : un devis peut ajouter et retirer à la fois ; deux
              champs saisis, le troisième calculé. Ou détaillé, poste par poste */}
          {detaille ? (
            <div>
              <label style={LABEL}>Détail du devis</label>
              <DetailDevis postes={postes} onChange={changerPostes} categorieDevis={categorie} totaux={saisieDetail.totaux}
                onAbandonner={() => changerPostes([])} />
              <p style={{ fontSize: 11, color: 'var(--jga-beige)', marginTop: 4 }}>
                {saisieDetail.erreur ?? `≈ ${euro(computedTtc) ?? '0,00 €'} TTC. Chaque poste compte dans sa catégorie.`}
              </p>
            </div>
          ) : (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              {[
                { champ: 'plus', libelle: 'Plus-value HT', signe: '+', couleur: ROUGE_PLUS, fond: 'rgba(193,32,26,0.08)' },
                { champ: 'moins', libelle: 'Moins-value HT', signe: '−', couleur: VERT_MOINS, fond: 'rgba(28,122,64,0.10)' },
                { champ: 'net', libelle: 'Net HT', signe: '=', couleur: '#1F1B17', fond: 'rgba(0,0,0,0.05)' },
              ].map(c => {
                const calcule = saisieMontants.calcules.includes(c.champ) && saisieMontants.valeurs[c.champ] !== ''
                return (
                <div key={c.signe}>
                  <label style={{ ...LABEL, whiteSpace: 'nowrap' }}>{c.libelle}</label>
                  <div style={{ display: 'flex' }}>
                    <span aria-hidden="true" style={{
                      width: 32, height: 38, flexShrink: 0, boxSizing: 'border-box',
                      border: '0.5px solid rgba(0,0,0,0.15)', borderRight: 'none',
                      backgroundColor: c.fond, color: c.couleur, fontSize: 17, fontWeight: 500,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>{c.signe}</span>
                    <input
                      type="number"
                      min={c.champ === 'net' ? undefined : 0}
                      step="0.01"
                      value={saisieMontants.valeurs[c.champ]}
                      onChange={e => setSaisieMontants(etat => saisirMontant(etat, c.champ, e.target.value))}
                      placeholder="0"
                      style={{
                        ...INPUT, flex: 1, minWidth: 0,
                        ...(calcule ? { backgroundColor: 'white', color: '#5E5854', fontStyle: 'italic' } : {}),
                      }}
                    />
                  </div>
                  <div style={{ height: 14, fontSize: 10, fontStyle: 'italic', color: 'var(--jga-beige)', marginTop: 2 }}>
                    {calcule ? 'calculé' : ''}
                  </div>
                </div>
                )
              })}
            </div>
            {saisieMontants.erreur ? (
              <p role="alert" style={{ fontSize: 11, color: '#B8412C', marginTop: 4 }}>{saisieMontants.erreur}</p>
            ) : (
              <p style={{ fontSize: 11, color: 'var(--jga-beige)', marginTop: 4 }}>
                {saisieMontants.vide
                  ? 'Saisissez deux montants parmi les trois, le troisième se calcule. Un seul suffit si le devis ne fait qu’ajouter ou que retirer.'
                  : `Net : ${montants.montant_ht > 0 ? '+' : ''}${euro(montants.montant_ht) ?? '0,00 €'} HT${montants.montant_ht ? ` ≈ ${euro(computedTtc)} TTC` : ''}`}
              </p>
            )}
            <button type="button" onClick={() => setPostes(postesDepuisMontants(saisieMontants.plus, saisieMontants.moins))}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 8, padding: '5px 10px', minHeight: 0, borderRadius: 3, border: '0.5px solid #2A8A4E', background: 'transparent', color: '#2A8A4E', fontSize: 11.5, cursor: 'pointer' }}>
              <ListPlus size={13} /> Détailler les plus et moins-values du devis
            </button>
          </div>
          )}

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

          {/* PDF du devis de l'entreprise (migration 088) */}
          <div>
            <label style={LABEL}>PDF du devis</label>
            <input ref={choixDevis} type="file" accept="application/pdf,.pdf" style={{ display: 'none' }}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choisirDevis(f) }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {(fichierDevis || devisActuel) ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#1B3A5C', minWidth: 0, overflowWrap: 'anywhere' }}>
                  <FileText size={14} style={{ flexShrink: 0 }} />
                  {fichierDevis ? fichierDevis.name : devisActuel}
                  {fichierDevis && <span style={{ fontSize: 11, color: '#9C9591' }}>(envoyé à l’enregistrement)</span>}
                </span>
              ) : (
                <span style={{ fontSize: 12, color: '#9C9591' }}>
                  {retirerDevis ? 'Le devis sera retiré à l’enregistrement.' : 'Aucun PDF joint.'}
                </span>
              )}
              <button type="button" onClick={() => choixDevis.current?.click()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 3, border: '0.5px solid #2A8A4E', background: 'transparent', color: '#2A8A4E', fontSize: 11, cursor: 'pointer' }}>
                <Paperclip size={11} /> {fichierDevis || devisActuel ? 'Remplacer' : 'Joindre le PDF'}
              </button>
              {fichierDevis && (
                <button type="button" onClick={() => setFichierDevis(null)}
                  style={{ fontSize: 11, color: '#9C9591', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  Annuler ce choix
                </button>
              )}
              {!fichierDevis && devisActuel && (
                <button type="button" onClick={() => setRetirerDevis(true)}
                  style={{ fontSize: 11, color: '#B8412C', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  Retirer
                </button>
              )}
              {retirerDevis && !fichierDevis && (
                <button type="button" onClick={() => setRetirerDevis(false)}
                  style={{ fontSize: 11, color: '#9C9591', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                  Garder le devis
                </button>
              )}
            </div>
            {refusFichier && <p style={{ fontSize: 11, color: '#B8412C', marginTop: 4 }}>{refusFichier}</p>}
          </div>
        </div>

        {erreurEnregistrement && (
          <p role="alert" style={{ fontSize: 12, color: '#B8412C', marginTop: 16 }}>
            La ligne n’a pas été enregistrée : {erreurEnregistrement}
          </p>
        )}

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

// Une seule bande, peu haute : le tableau est l'essentiel de la page et
// doit garder la place (demande de l'agence). Intitulé au-dessus, montant
// dessous, blocs bien espacés pour que les montants ne se collent pas ;
// l'alerte des aléas colore leur chiffre au lieu d'ajouter une rangée.
function Chiffre({ label, valeur, sous, couleur, alerte, title, fond }) {
  const teinte = alerte ? '#92400E' : null
  return (
    <div title={title} style={{
      display: 'flex', flexDirection: 'column', gap: 1, padding: '4px 18px', whiteSpace: 'nowrap',
      backgroundColor: alerte ? '#FDE68A' : fond ?? 'transparent', borderRadius: 2,
    }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 500, color: teinte ?? '#9C9591', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
        {alerte && <AlertTriangle size={11} />}
        {label}
      </span>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: teinte ?? couleur ?? '#1F1B17' }}>{valeur}</span>
        {sous && <span style={{ fontSize: 11, color: teinte ?? '#9C9591' }}>{sous}</span>}
      </span>
    </div>
  )
}

// Marge admissible des plus-values, consultable de tous et modifiable par
// qui peut modifier la fiche de l'affaire (la colonne est sur `affaires`)
function BoutonMarge({ marge, nbAuDela, onModifier, affaire }) {
  const contenu = (
    <>
      Marge <b style={{ color: '#1F1B17', fontWeight: 500, marginLeft: 3 }}>{marge == null ? 'sans limite' : libelleMarge(marge)}</b>
      {nbAuDela > 0 && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6, color: ORANGE_MARGE, fontWeight: 600 }}>
          <Landmark size={12} strokeWidth={2.2} /> {nbAuDela} lot{nbAuDela > 1 ? 's' : ''} au-delà
        </span>
      )}
    </>
  )
  const modifiable = !!onModifier && margeModifiable(affaire)
  const aide = !margeModifiable(affaire)
    ? 'Marge admissible des plus-values (15 % d’un marché public). Pour la modifier, la base doit recevoir la migration 090.'
    : `Marge admissible des plus-values de chaque entreprise par rapport à son marché${modifiable ? ' — cliquer pour la modifier' : ''}`
  if (!modifiable) return <span title={aide} style={{ display: 'inline-flex', alignItems: 'center' }}>{contenu}</span>
  return (
    <button type="button" onClick={onModifier} title={aide}
      style={{ display: 'inline-flex', alignItems: 'center', fontSize: 11, color: '#9C9591', background: 'none', border: 'none', borderBottom: '0.5px dashed rgba(0,0,0,0.3)', cursor: 'pointer', padding: 0, minHeight: 0, fontFamily: 'inherit' }}>
      {contenu}
    </button>
  )
}

function Bandeau({ totaux, affaire, tva, onModifier, marge, nbAuDela = 0, onModifierMarge }) {
  const { marches_base_ht, total_aleas_ht, total_adaptation_ht, total_mo_ht, total_general_ht, total_general_ttc, delta_pct, alea_budget_pct } = totaux
  const seuilPct = affaire?.seuil_aleas_pct ?? 5
  const aleaAlert = alea_budget_pct > seuilPct && marches_base_ht > 0
  const signe = (v) => (v ? `${v > 0 ? '+' : ''}${euro(v)} HT` : '—')
  const separateur = <span style={{ width: 0.5, alignSelf: 'stretch', backgroundColor: 'rgba(0,0,0,0.10)', margin: '4px 0' }} />

  return (
    <div style={{
      display: 'flex', alignItems: 'stretch', flexWrap: 'wrap', columnGap: 0, rowGap: 4,
      backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.08)', padding: '4px 6px', flexShrink: 0,
    }}>
      <Chiffre label="Marchés" valeur={`${euro(marches_base_ht) ?? '—'} HT`} />
      {separateur}
      <Chiffre label="Aléas" valeur={signe(total_aleas_ht)} couleur={couleurSens(total_aleas_ht)} fond={CAT.aleas.fond} alerte={aleaAlert}
        sous={marches_base_ht > 0 ? `${alea_budget_pct.toFixed(1).replace('.', ',')} % / ${seuilPct} %` : null}
        title={aleaAlert
          ? `Les aléas dépassent le seuil contractuel de ${seuilPct} % : un avenant au contrat peut être nécessaire.`
          : `Seuil contractuel des aléas : ${seuilPct} %`} />
      {separateur}
      <Chiffre label="Adapt. MOE" valeur={signe(total_adaptation_ht)} couleur={couleurSens(total_adaptation_ht)} fond={CAT.adaptation_moe.fond} />
      {separateur}
      <Chiffre label="Dem. MO" valeur={signe(total_mo_ht)} couleur={couleurSens(total_mo_ht)} fond={CAT.demande_mo.fond} />
      {separateur}
      <Chiffre label="Total" valeur={`${euro(total_general_ht) ?? '—'} HT`} couleur={colorDelta(delta_pct, marge)}
        sous={[`${euro(total_general_ttc) ?? '—'} TTC`, marches_base_ht > 0 ? pct(delta_pct) : null].filter(Boolean).join(' · ')} />
      <div style={{ flex: 1 }} />
      {/* Deux lignes dans la hauteur des chiffres : la bande n'en gagne pas */}
      <div className="no-print" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', gap: 3, fontSize: 11, color: '#9C9591', whiteSpace: 'nowrap', padding: '2px 8px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* Le seuil des aléas est rappelé dans leur chiffre (« 2,0 % / 5 % ») */}
          <span title="TVA de l’affaire, appliquée aux lots qui n’ont pas leur propre taux">TVA <b style={{ color: '#1F1B17', fontWeight: 500 }}>{libelleTva(tva)}</b></span>
          {/* Paramètres = champs de la fiche : responsable ou administrateur */}
          {onModifier && (
            <button type="button" onClick={onModifier}
              style={{ fontSize: 11, color: 'var(--jga-orange)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, minHeight: 0 }}>
              Modifier
            </button>
          )}
        </span>
        <BoutonMarge marge={marge} nbAuDela={nbAuDela} onModifier={onModifierMarge} affaire={affaire} />
      </div>
    </div>
  )
}

// ─── Table header ─────────────────────────────────────────────────────────────

const TH = { fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.06em', textTransform: 'uppercase' }

const BOUTON_REGROUPER = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  width: 18, height: 18, minHeight: 0, padding: 0, borderRadius: 2,
  border: '0.5px solid rgba(0,0,0,0.12)', background: 'white', cursor: 'pointer',
}

function TableHeader({ tva, regroupees, onBasculer }) {
  const { colonnes, pctSepare } = useContext(ColonnesTravaux)
  const grille = useGrille()
  const unique = !!regroupees?.unique
  return (
    <div style={{ ...GOUTTIERE, padding: `8px ${MARGE_TABLEAU}px 7px`, backgroundColor: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.06)', flexShrink: 0 }}>
      {/* Chaque catégorie coiffe ses colonnes (deux, ou une si elle est
          regroupée) ; le bouton à côté du titre regroupe ou sépare ses
          colonnes + et −. */}
      <div style={{ ...grille, height: 24, alignItems: 'stretch' }}>
        {/* Une colonne pour les trois catégories, ou une par catégorie */}
        <div style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
          {onBasculer && (
            <button type="button" className="no-print" onClick={() => onBasculer('unique')} data-consultation="libre"
              title={unique ? 'Une colonne par catégorie : aléas, adaptations MOE, demandes MO' : 'Les trois catégories dans une seule colonne, chacune sous sa couleur'}
              style={{ ...BOUTON_REGROUPER, width: 'auto', height: 20, gap: 5, padding: '0 8px', fontSize: 10.5, color: '#5E5854', whiteSpace: 'nowrap' }}>
              {unique ? <ChevronsLeftRight size={12} strokeWidth={2} /> : <ChevronsRightLeft size={12} strokeWidth={2} />}
              {unique ? 'Séparer les catégories' : 'Une seule colonne'}
            </button>
          )}
        </div>
        {unique ? <div /> : CATEGORIES_FINANCIER.map(cat => {
          const regroupee = !!regroupees?.[cat]
          const Icone = regroupee ? ChevronsLeftRight : ChevronsRightLeft
          return (
            <div key={cat} style={{
              gridColumn: `span ${regroupee ? 1 : 2}`, minWidth: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              ...TH, color: CAT[cat].texte, whiteSpace: 'nowrap',
              backgroundColor: CAT[cat].fond, borderRadius: 2,
            }}>
              <span>{CAT[cat].entete}</span>
              {onBasculer && (
                <button type="button" className="no-print" onClick={() => onBasculer(cat)} data-consultation="libre"
                  title={regroupee ? 'Séparer les plus-values et les moins-values' : 'Regrouper plus-values et moins-values en une colonne'}
                  aria-label={regroupee ? `${CAT[cat].entete} : séparer plus et moins` : `${CAT[cat].entete} : regrouper en une colonne`}
                  style={{ ...BOUTON_REGROUPER, color: CAT[cat].texte }}>
                  <Icone size={12} strokeWidth={2} />
                </button>
              )}
            </div>
          )
        })}
        <div />
        {/* Le % se regroupe ou se sépare comme une catégorie */}
        <div style={{
          gridColumn: `span ${pctSepare ? 2 : 1}`, minWidth: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          ...TH, whiteSpace: 'nowrap', paddingBottom: 4, borderBottom: '1px solid #9C9591',
        }}>
          <span>%</span>
          {onBasculer && (
            <button type="button" className="no-print" onClick={() => onBasculer('pct')} data-consultation="libre"
              title={pctSepare ? 'Un seul % (net)' : 'Séparer le % des plus-values et celui des moins-values'}
              aria-label={pctSepare ? '% : regrouper en une colonne' : '% : séparer plus et moins'}
              style={{ ...BOUTON_REGROUPER, color: '#5E5854' }}>
              {pctSepare ? <ChevronsRightLeft size={12} strokeWidth={2} /> : <ChevronsLeftRight size={12} strokeWidth={2} />}
            </button>
          )}
        </div>
        <div />
        <div />
      </div>
      <div style={{ ...grille, marginTop: 7 }}>
        <div style={TH}>Lot – Entreprise / Désignation</div>
        <div style={{ ...TH, textAlign: 'center' }}>Statut</div>
        {unique ? (
          <div title="Plus-values en rouge, moins-values en vert ; la couleur du fond dit la catégorie" style={{ minWidth: 0, textAlign: 'right', ...TH }}>Travaux suppl. HT</div>
        ) : colonnes.map(({ cat, sens }) => (
          <div key={`${cat}-${sens}`}
            title={`${CAT[cat].label} : ${sens === 'plus' ? 'plus-values' : sens === 'moins' ? 'moins-values' : 'plus-values et moins-values additionnées'}`}
            // « Net » centré sous son titre (demande de l'agence) ; + et −
            // restent au bord droit, au-dessus des montants
            style={{ minWidth: 0, textAlign: sens === 'net' ? 'center' : 'right', ...TH }}>
            {sens === 'plus' ? '+ Plus' : sens === 'moins' ? '− Moins' : 'Net'}
          </div>
        ))}
        <div style={{ textAlign: 'right', ...TH }}>Total HT</div>
        {pctSepare ? <>
          <div title="Plus-values, en % du marché de base" style={{ textAlign: 'right', ...TH }}>+ Plus</div>
          <div title="Moins-values, en % du marché de base" style={{ textAlign: 'right', ...TH }}>− Moins</div>
        </> : <div title="Plus-values et moins-values additionnées, en % du marché de base" style={{ textAlign: 'center', ...TH }}>Net</div>}
        <div
          title={`TVA ${formatTvaPct(tva)} par défaut (paramètres de l'affaire) ; un lot peut avoir son propre taux, réglé dans Entreprises & Lots`}
          style={{ textAlign: 'right', ...TH, cursor: 'help' }}
        >
          Total TTC
        </div>
        <div />
      </div>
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
    fontSize: 10.5, fontWeight: 600, backgroundColor: st.bg, color: st.color, borderRadius: 3,
    border: `1px solid ${st.bord}`, padding: '2px 7px', whiteSpace: 'nowrap', textDecoration: 'none',
    // Toute la largeur de la colonne : les statuts se lisent d'un coup d'œil
    width: '100%', boxSizing: 'border-box', textAlign: 'center', minWidth: 0, overflow: 'hidden',
  }
  if (!onChanger) return <span style={{ ...etiquette, display: 'block' }}>{st.label}</span>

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
          ...etiquette, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 0,
          cursor: 'pointer', padding: '2px 4px 2px 7px', opacity: enCours ? 0.5 : 1,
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
                <span style={{ fontSize: 11, fontWeight: 500, backgroundColor: s.bg, color: s.color, border: `1px solid ${s.bord}`, borderRadius: 3, padding: '2px 8px', whiteSpace: 'nowrap' }}>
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

// ─── Devis en PDF d'une ligne (migration 088) ────────────────────────────────
// Joint : « Devis » ouvre l'aperçu. Absent : « Joindre le devis » choisit le
// PDF (masqué en lecture seule).
function BoutonDevis({ ligne, onVoir, onJoindre }) {
  const choix = useRef(null)
  const [envoi, setEnvoi] = useState(false)
  const style = {
    display: 'inline-flex', alignItems: 'center', gap: 4, height: 20, padding: '0 7px',
    fontSize: 10, fontWeight: 500, whiteSpace: 'nowrap', borderRadius: 3, cursor: 'pointer',
    flexShrink: 0, minHeight: 0, fontFamily: 'inherit',
  }
  if (ligne.devis_chemin) {
    return (
      <button type="button" onClick={() => onVoir(ligne)} title={`Voir le devis — ${ligne.devis_nom ?? 'PDF'}`}
        style={{ ...style, border: '0.5px solid rgba(27,58,92,0.35)', background: 'rgba(27,58,92,0.08)', color: '#1B3A5C' }}>
        <FileText size={12} /> Devis
      </button>
    )
  }
  if (!onJoindre) return null
  return (
    <>
      <input ref={choix} type="file" accept="application/pdf,.pdf" style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setEnvoi(true)
          await onJoindre(ligne, f)
          setEnvoi(false)
        }} />
      <button type="button" onClick={() => choix.current?.click()} disabled={envoi}
        title="Joindre le PDF du devis de l’entreprise"
        className="financier-joindre-devis"
        style={{ ...style, border: '0.5px dashed rgba(0,0,0,0.25)', background: 'transparent', color: '#9C9591' }}>
        <Paperclip size={11} /> {envoi ? 'Envoi…' : 'Joindre le devis'}
      </button>
    </>
  )
}

// Case « comptée » devant le nom d'une ligne (migration 089) : une entreprise
// remet parfois deux devis au choix, seul celui coché entre dans les totaux.
// Sans la colonne en base, la ligne ne la porte pas et la case n'apparaît pas.
function CaseComptee({ ligne, onBasculer }) {
  if (!('comptee' in ligne) || ligne.statut === 'refuse') return <span style={{ width: 16, flexShrink: 0 }} />
  const cochee = ligne.comptee !== false
  const titre = cochee
    ? 'Compté dans les totaux — décocher pour l’en retirer'
    : 'Non compté dans les totaux — cocher pour l’intégrer'
  return (
    <button
      type="button" role="checkbox" aria-checked={cochee} aria-label={titre} title={titre}
      disabled={!onBasculer}
      onClick={() => onBasculer?.(ligne, !cochee)}
      style={{
        width: 16, height: 16, minWidth: 0, minHeight: 0, padding: 0, flexShrink: 0, borderRadius: 2,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${cochee ? 'var(--affaire-accent, #2A8A4E)' : '#B4ADA7'}`,
        background: cochee ? 'var(--affaire-accent, #2A8A4E)' : 'white',
        cursor: onBasculer ? 'pointer' : 'default',
      }}
    >
      {cochee && <Check size={11} color="white" strokeWidth={3} />}
    </button>
  )
}

function LigneRow({ ligne, taux = 1.2, filter, onEdit, onDelete, onOpenFtm, onChangerStatut, onBasculerComptee, onVoirDevis, onJoindreDevis }) {
  const [hovered, setHovered] = useState(false)
  const grille = useGrille()
  if (filter !== 'all' && ligne.statut !== filter) return null

  const isRefuse = ligne.statut === 'refuse'
  const nonComptee = !isRefuse && ligne.comptee === false
  const postes = detailLigne(ligne)
  const net = Number(ligne.montant_ht ?? 0)
  const couleurNet = isRefuse || nonComptee ? '#9C9591' : couleurSens(net)
  // Toucher le nom ouvre la même fenêtre que le crayon (la fiche pour une
  // FTM, consultable même en lecture seule)
  const ouvrir = ligne.ftm_id ? () => onOpenFtm(ligne.ftm_id) : onEdit ? () => onEdit(ligne) : null

  const attenuation = isRefuse ? 0.65 : nonComptee ? 0.5 : 1
  return (
    <div style={{ opacity: attenuation, borderTop: '0.5px solid rgba(0,0,0,0.07)' }}>
    <div
      data-ligne-id={ligne.id}
      style={{
        ...grille,
        padding: '6px 14px',
        backgroundColor: hovered ? '#FAFAFA' : '#FAFAF9',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* La désignation s'affiche en entier, sur plusieurs lignes s'il le faut */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, minWidth: 0 }}>
        <CaseComptee ligne={ligne} onBasculer={onBasculerComptee} />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 3, minWidth: 0 }}>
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
              textDecoration: isRefuse ? 'line-through' : 'none', fontFamily: 'inherit', minWidth: 0,
            }}>
            {ligne.intitule}
          </button>
        ) : (
          <span title={ligne.commentaire ?? undefined} style={{ fontSize: 12, color: '#1F1B17', whiteSpace: 'normal', overflowWrap: 'anywhere', lineHeight: 1.4, minWidth: 0, textDecoration: isRefuse ? 'line-through' : 'none' }}>
            {ligne.intitule}
          </span>
        )}
        {nonComptee && (
          <span style={{ fontSize: 10, color: '#9C9591', fontStyle: 'italic', whiteSpace: 'nowrap', flexShrink: 0 }}>non compté</span>
        )}
        {(ligne.numero_avenant || ligne.date_devis) && (
          <span style={{ fontSize: 10, color: '#9C9591', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {[
              ligne.numero_avenant ? `Av. n°${ligne.numero_avenant}` : null,
              ligne.date_devis ? `devis du ${new Date(`${ligne.date_devis}T00:00:00`).toLocaleDateString('fr-FR')}` : null,
            ].filter(Boolean).join(' · ')}
          </span>
        )}
        <BoutonDevis ligne={ligne} onVoir={onVoirDevis} onJoindre={onJoindreDevis} />
        </div>
      </div>
      <div style={{ minWidth: 0, padding: '0 4px' }}><MenuStatut ligne={ligne} onChanger={onChangerStatut} /></div>
      {/* Détaillé, le devis laisse ses montants à ses postes, dessous ; son
          total est à droite. La colonne Total HT s'additionne ainsi de haut
          en bas : marché, devis, sous-total. */}
      <CasesPlusMoins pm={postes.length ? null : plusMoinsValues([ligne])} attenue={nonComptee} barre={isRefuse} />
      <div style={{ minWidth: 0, textAlign: 'right', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', color: couleurNet, textDecoration: isRefuse ? 'line-through' : 'none' }}>
        {net ? `${net > 0 ? '+' : ''}${euro(net)}` : '—'}
      </div>
      <CasesPourcent vide />
      <div style={{ minWidth: 0, textAlign: 'right', fontSize: 11, whiteSpace: 'nowrap', color: 'var(--jga-beige)' }}>
        {net && ligneComptee(ligne) ? euro(net * taux) : null}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4, opacity: hovered ? 1 : 0, transition: 'opacity 0.1s', visibility: onDelete ? 'visible' : 'hidden' }}>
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
    {postes.map((p, i) => (
      <div key={i} style={{ ...grille, padding: '1px 14px 3px', backgroundColor: '#FAFAF9' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, paddingLeft: 30, minWidth: 0, fontSize: 11.5, color: '#5E5854', lineHeight: 1.35 }}>
          <span aria-hidden="true" style={{ color: '#B4ADA7', flexShrink: 0 }}>–</span>
          <span style={{ minWidth: 0, overflowWrap: 'anywhere', textDecoration: isRefuse ? 'line-through' : 'none' }}>{p.intitule}</span>
        </div>
        <div />
        <CasesPlusMoins pm={plusMoinsValues([p])} taille={11.5} attenue={nonComptee} barre={isRefuse} />
      </div>
    ))}
    </div>
  )
}

function LotSection({ lot, marge, filter, onAdd, onEdit, onDelete, onOpenFtm, onChangerStatut, onBasculerComptee, onVoirDevis, onJoindreDevis, affaireId, navigate }) {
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
            <span style={{ fontSize: 11, fontWeight: 700, color: couleurSens(lot.total_supplements_ht), whiteSpace: 'nowrap' }}>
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
          <LigneRow key={ligne.id} ligne={ligne} taux={lot.taux_tva} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} onChangerStatut={onChangerStatut} onBasculerComptee={onBasculerComptee} onVoirDevis={onVoirDevis} onJoindreDevis={onJoindreDevis} />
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
        {/* Lot et entreprise ensemble : l'entreprise passe à la ligne plutôt
            que d'être coupée */}
        <div style={{ gridColumn: 'span 2', minWidth: 0, fontSize: 12, color: '#1F1B17', lineHeight: 1.35 }}>
          <span style={{ fontWeight: 600 }}>{libelleNumeroLot(lot)}</span>
          {lot.entreprise?.raison_sociale && <span style={{ color: '#5E5854' }}> – {lot.entreprise.raison_sociale}</span>}
        </div>
        <CasesPlusMoins />
        <Cel right bold>{euro(lot.marche_base_ht)}</Cel>
        <CasesPourcent base />
        <Cel right muted>
          {euro(lot.marche_base_ttc)}
          {lot.taux_tva_propre != null && <span style={{ display: 'block', fontSize: 10 }}>TVA {libelleTva(lot.taux_tva)}</span>}
        </Cel>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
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
                st.montant_ht != null ? `${euro(st.montant_ht) ?? '0,00 €'} sous-traités` : null,
                st.facture_cumule_ht != null ? `${euro(st.facture_cumule_ht) ?? '0,00 €'} facturés` : null,
                st.prestations,
                st.paiement_direct ? 'paiement direct' : null,
              ].filter(Boolean).map(t => ` · ${t}`).join('')}
            </div>
          ))}
        </div>
      )}

      {/* Lignes supplémentaires */}
      {lot.lignes.map(ligne => (
        <LigneRow key={ligne.id} ligne={ligne} taux={lot.taux_tva} filter={filter} onEdit={onEdit} onDelete={onDelete} onOpenFtm={onOpenFtm} onChangerStatut={onChangerStatut} onBasculerComptee={onBasculerComptee} onVoirDevis={onVoirDevis} onJoindreDevis={onJoindreDevis} />
      ))}

      {/* Sous-total */}
      {hasVisibleLines && (
        <Row bg="rgba(42,138,78,0.12)" border>
          <Cel indent color="#2A8A4E" bold>Sous-total Lot {numeroLot(lot)}</Cel>
          <Cel />
          <CasesPlusMoins pm={lot.plus_moins} total />
          <Cel right bold color="#2A8A4E">{euro(lot.total_lot_ht)}</Cel>
          <CasesPourcent pm={lot.plus_moins} marche={lot.marche_base_ht} marge={marge} gras />
          <Cel right muted>{euro(lot.total_lot_ttc)}</Cel>
          <div />
        </Row>
      )}
      {lotDepasseMarge(lot, marge) && <MentionPrefecture lot={lot} marge={marge} />}
    </div>
  )
}

// ─── Ligne totaux ─────────────────────────────────────────────────────────────

const PETIT_LIBELLE = { fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.06em', textTransform: 'uppercase', marginRight: 6 }

function TotalsRow({ totaux, lots, marge, regroupees, onBasculer }) {
  const restes = libellesResteAFaire(resteAFaire(lots))
  const { marches_base_ht, total_general_ht, total_general_ttc } = totaux
  const { colonnes } = useContext(ColonnesTravaux)
  const grille = useGrille()
  // Travaux supplémentaires toutes catégories confondues, sous le total :
  // plus-values et moins-values séparées, ou leur net (bouton du libellé)
  const cumul = cumulPlusMoins(totaux.plus_moins)
  const pcts = pourcentsPlusMoins(totaux.plus_moins, marches_base_ht)
  const cumulRegroupe = !!regroupees?.cumul
  const signe = (v) => (v ? `${v > 0 ? '+' : ''}${euro(v)}` : '—')
  const enPct = (v) => (marches_base_ht > 0 && v ? <span style={{ fontSize: 11, fontWeight: 400, color: '#9C9591', marginLeft: 5 }}>({pct(v)})</span> : null)
  return (
    <div style={{
      ...GOUTTIERE, padding: `10px ${MARGE_TABLEAU}px 8px`,
      backgroundColor: 'white', borderTop: '1.5px solid rgba(0,0,0,0.1)',
      flexShrink: 0,
    }}>
      <div style={grille}>
        <div style={{ fontSize: 12, fontWeight: 500, color: '#1F1B17' }}>TOTAL GÉNÉRAL</div>
        <div title="Devis en attente, à valider ; devis validés dont l’avenant reste à signer" style={{ minWidth: 0, fontSize: 10.5, fontWeight: 600, color: '#92400E', textAlign: 'center', lineHeight: 1.25 }}>
          {restes.map(t => <div key={t}>{t}</div>)}
        </div>
        <CasesPlusMoins pm={totaux.plus_moins} total taille={regroupees?.unique ? 13 : 12} />
        <div style={{ textAlign: 'right', fontSize: 14, fontWeight: 500, color: colorDelta(totaux.delta_pct, marge) }}>
          {euro(total_general_ht) ?? '—'}
        </div>
        <CasesPourcent pm={totaux.plus_moins} marche={marches_base_ht} marge={marge} gras />
        <div style={{ textAlign: 'right', fontSize: 12, color: '#5E5854' }}>
          {euro(total_general_ttc)}
        </div>
        <div />
      </div>
      {/* Colonne unique : le détail par catégorie, qui sert de légende */}
      {regroupees?.unique ? (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '5px 8px', marginTop: 7, paddingTop: 7, borderTop: '0.5px solid rgba(0,0,0,0.08)', fontSize: 12, whiteSpace: 'nowrap' }}>
          {CATEGORIES_FINANCIER.map(cat => {
            const { plus, moins } = totaux.plus_moins[cat]
            return (
              <span key={cat} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8, padding: '3px 10px', borderRadius: 2, backgroundColor: CAT[cat].fond }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: CAT[cat].texte }}>{CAT[cat].label}</span>
                {plus ? <b style={{ color: ROUGE_PLUS }}>{signe(plus)}</b> : null}
                {moins ? <b style={{ color: VERT_MOINS }}>{signe(moins)}</b> : null}
                {!plus && !moins && <span style={{ color: '#9C9591' }}>—</span>}
              </span>
            )
          })}
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 18, fontSize: 13 }}>
            <span><span style={PETIT_LIBELLE}>Plus-values</span><b style={{ color: couleurSens(cumul.plus) }}>{signe(cumul.plus)}</b>{enPct(pcts.plus)}</span>
            <span><span style={PETIT_LIBELLE}>Moins-values</span><b style={{ color: couleurSens(cumul.moins) }}>{signe(cumul.moins)}</b>{enPct(pcts.moins)}</span>
          </span>
        </div>
      ) : (
      <div style={{ ...grille, marginTop: 7, paddingTop: 7, borderTop: '0.5px solid rgba(0,0,0,0.08)' }}>
        <div style={{ gridColumn: 'span 2', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#5E5854', minWidth: 0 }}>
          <span>Travaux supplémentaires, toutes catégories</span>
          {onBasculer && (
            <button type="button" className="no-print" onClick={() => onBasculer('cumul')} data-consultation="libre"
              title={cumulRegroupe ? 'Séparer les plus-values et les moins-values' : 'Un seul montant (net)'}
              aria-label={cumulRegroupe ? 'Toutes catégories : séparer plus et moins' : 'Toutes catégories : regrouper en un montant'}
              style={{ ...BOUTON_REGROUPER, color: '#5E5854' }}>
              {cumulRegroupe ? <ChevronsLeftRight size={12} strokeWidth={2} /> : <ChevronsRightLeft size={12} strokeWidth={2} />}
            </button>
          )}
        </div>
        <div style={{ gridColumn: `span ${colonnes.length}`, display: 'flex', justifyContent: 'flex-end', alignItems: 'baseline', gap: 18, fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', minWidth: 0 }}>
          {cumulRegroupe ? (
            <span><span style={PETIT_LIBELLE}>Net</span><span style={{ color: cumul.net < 0 ? VERT_MOINS : cumul.net > 0 ? ROUGE_PLUS : '#9C9591' }}>{signe(cumul.net)}</span>{enPct(pcts.net)}</span>
          ) : <>
            <span><span style={PETIT_LIBELLE}>Plus-values</span><span style={{ color: cumul.plus ? ROUGE_PLUS : '#9C9591' }}>{signe(cumul.plus)}</span>{enPct(pcts.plus)}</span>
            <span><span style={PETIT_LIBELLE}>Moins-values</span><span style={{ color: cumul.moins ? VERT_MOINS : '#9C9591' }}>{signe(cumul.moins)}</span>{enPct(pcts.moins)}</span>
          </>}
        </div>
        <div />
        <CasesPourcent vide />
        <div />
        <div />
      </div>
      )}
    </div>
  )
}

// ─── Module principal ─────────────────────────────────────────────────────────

// En lecture seule (affaire dont on n'est pas collaborateur) : le tableau et
// les fiches se consultent, aucun bouton ne modifie.
export default function FinancierChantierModule({ lectureSeule = false, peutModifierFiche = true }) {
  const { affaireId } = useParams()
  const navigate = useNavigate()
  const { affaire, loading: affaireLoading, refetch: refetchAffaire } = useAffaire(affaireId)
  const {
    tableau, suivi, situationsDisponibles, loading: tableauLoading, addLigne, updateLigne, deleteLigne, suppressions, annulerSuppression, basculerComptee, refetch: refetchFinancier,
    joindreDevis, retirerDevis, lireDevis,
    ajouterSituation, modifierSituation, supprimerSituation, ecrireCase, modifierMarche,
  } = useSuiviFinancier(affaireId, affaire)
  const { lots, totaux } = tableau
  const marge = margeAdmissible(affaire)
  const lotsAuDela = lotsAuDelaDeLaMarge(lots, marge)
  const [margeOuverte, setMargeOuverte] = useState(false)
  const { ftms, createFtm, updateFtm, deleteFtm } = useFtm(affaireId)
  const loading = affaireLoading || tableauLoading

  const [filter, setFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingLigne, setEditingLigne] = useState(null)
  const [defaultLotId, setDefaultLotId] = useState(null)
  const [editAffaireOpen, setEditAffaireOpen] = useState(false)
  const [exportPdfOuvert, setExportPdfOuvert] = useState(false)
  // Catégories regroupées en une colonne (réglage de l'appareil, par affaire)
  const [regroupement, setRegroupement] = useState(() => ({ affaireId, valeur: lireRegroupementLocal(affaireId) }))
  if (regroupement.affaireId !== affaireId) setRegroupement({ affaireId, valeur: lireRegroupementLocal(affaireId) })
  const regroupees = regroupement.valeur
  const colonnesAffichees = { colonnes: colonnesTravaux(regroupees), pctSepare: !regroupees.pct }
  const basculerRegroupement = (cat) => {
    const valeur = { ...regroupees, [cat]: !regroupees[cat] }
    ecrireRegroupementLocal(affaireId, valeur)
    setRegroupement({ affaireId, valeur })
  }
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
  const [ligneASupprimer, setLigneASupprimer] = useState(null)
  const [erreurSuppressionLigne, setErreurSuppressionLigne] = useState(null)
  const lotsReels = lots.filter(l => !l.sansLot)
  // Onglet ouvert, gardé dans l'adresse (un rechargement y ramène)
  const onglet = ['situations', 'fin'].includes(params.get('onglet')) ? params.get('onglet') : 'marches'
  const changerOnglet = (id) => setParams(p => {
    const q = new URLSearchParams(p)
    if (id === 'marches') q.delete('onglet'); else q.set('onglet', id)
    return q
  }, { replace: true })

  const tva = affaire?.taux_tva ?? 1.20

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
    setErreurSuppressionLigne(null)
    setLigneASupprimer(ligne)
  }

  const supprimerLigne = async () => {
    const { error } = await deleteLigne(ligneASupprimer.id)
    if (error) { setErreurSuppressionLigne(error.message ?? 'La ligne n’a pas pu être supprimée.'); return }
    setLigneASupprimer(null)
  }

  // Le devis choisi dans la fenêtre part une fois la ligne enregistrée (une
  // ligne nouvelle n'a son identifiant qu'à ce moment)
  const handleSave = async (data, { fichierDevis = null, retirerDevis: retirer = false } = {}) => {
    setErreurDevis(null)
    let id = editingLigne?.id ?? null
    let error
    if (editingLigne) ({ error } = await updateLigne(editingLigne.id, data))
    else ({ id, error } = await addLigne(data))
    // Refusée : la fenêtre reste ouverte avec le motif, rien n'est perdu
    if (error) return { error }
    setModalOpen(false)
    montrerLot(data.lot_id, id)
    if (id && fichierDevis) {
      const { error } = await joindreDevis(id, fichierDevis)
      if (error) setErreurDevis(`Le devis n’a pas été joint : ${error.message ?? error}`)
    } else if (id && retirer) {
      const { error } = await retirerDevis(id)
      if (error) setErreurDevis(`Le devis n’a pas été retiré : ${error.message ?? error}`)
    }
    return { error: null }
  }

  // Devis joint depuis la ligne elle-même, et aperçu ouvert : relu dans le
  // tableau à chaque rendu (un devis remplacé change de chemin)
  const [erreurDevis, setErreurDevis] = useState(null)
  const [devisOuvertId, setDevisOuvertId] = useState(null)
  const ligneDevis = devisOuvertId
    ? lots.flatMap(l => l.lignes).find(l => l.id === devisOuvertId && l.devis_chemin) ?? null
    : null
  const joindreDevisLigne = async (ligne, fichier) => {
    setErreurDevis(null)
    const { error } = await joindreDevis(ligne.id, fichier)
    if (error) setErreurDevis(`Le devis n’a pas été joint : ${error.message ?? error}`)
  }
  const fermerDevis = () => setDevisOuvertId(null)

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

  // L'erreur s'affiche au même endroit que celle d'un statut
  const basculerCompteeLigne = async (ligne, comptee) => {
    setErreurStatut(null)
    const { error } = await basculerComptee(ligne.id, comptee)
    if (error) setErreurStatut(error.message ?? 'La ligne n’a pas pu être modifiée.')
  }

  // Flèche de retour (comme au planning) : la dernière ligne supprimée
  // revient à sa place, et la liste se recentre sur elle
  const libelleRetour = libelleAnnulation(suppressions)
  const annuler = async () => {
    setErreurStatut(null)
    const { error, ligne } = await annulerSuppression()
    if (error) setErreurStatut(error.message)
    else if (ligne) montrerLot(ligne.lot_id, ligne.id)
  }
  // Le raccourci lit toujours la dernière version (sans se réabonner à chaque rendu)
  const annulerRef = useRef(annuler)
  useEffect(() => { annulerRef.current = annuler })

  // ⌘Z / Ctrl+Z : ni pendant une saisie, ni fenêtre ouverte (le geste y a
  // un autre sens), ni hors de l'onglet des lignes
  useEffect(() => {
    if (lectureSeule || onglet !== 'marches') return undefined
    const touche = (e) => {
      if (e.key.toLowerCase() !== 'z' || e.shiftKey || !(e.metaKey || e.ctrlKey)) return
      const actif = document.activeElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(actif?.tagName) || actif?.isContentEditable) return
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return
      if (!libelleRetour) return
      e.preventDefault()
      annulerRef.current()
    }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [lectureSeule, onglet, libelleRetour])

  const exporterExcel = () => exporterSuiviFinancierExcel({ affaire, tableau, suivi })
  // Stable : la fenêtre s'abonne à Échap avec elle
  const fermerExportPdf = useCallback(() => setExportPdfOuvert(false), [])

  // Écriture comptée : un refus RLS (fiche réservée au responsable) ne rend
  // pas d'erreur, il ne touche aucune ligne
  const enregistrerMarge = async (valeur) => {
    const { data, error } = await supabase.from('affaires')
      .update({ marge_plus_values_pct: valeur }).eq('id', affaireId).select('id')
    if (error) return { error }
    if (!data?.length) return { error: { message: 'seul le responsable de l’affaire peut modifier ce réglage.' } }
    await refetchAffaire()
    return { error: null }
  }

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

  // Recherche du bandeau (les situations ont leur propre fenêtre, dans leur
  // onglet ; la FTM et les onglets passent par l'adresse)
  useOuvertureRecherche({
    'marge': () => { if (!lectureSeule && peutModifierFiche && margeModifiable(affaire)) setMargeOuverte(true) },
    'export-pdf': () => setExportPdfOuvert(true),
    'ligne-financiere': () => { if (!lectureSeule) handleAdd(null) },
  }, { pret: !loading })

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div className="w-6 h-6 border-2 rounded-full animate-spin"
          style={{ borderColor: 'var(--jga-green-light)', borderTopColor: 'var(--jga-green)' }} />
      </div>
    )
  }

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

        {/* Chiffres clés et paramètres, sur une bande */}
        <Bandeau totaux={totaux} affaire={affaire} tva={tva}
          onModifier={!lectureSeule && peutModifierFiche ? () => setEditAffaireOpen(true) : null}
          marge={marge} nbAuDela={lotsAuDela.length}
          onModifierMarge={!lectureSeule && peutModifierFiche ? () => setMargeOuverte(true) : null} />

        {/* Onglets à gauche, actions à droite : une seule rangée */}
        <div className="no-print" style={{
          display: 'flex', alignItems: 'flex-end', flexWrap: 'wrap', columnGap: 12, padding: '0 20px',
          backgroundColor: 'white', borderBottom: '1px solid var(--affaire-accent, #2A8A4E)', flexShrink: 0,
        }}>
          <div role="tablist" style={{ display: 'flex', gap: 4, paddingTop: 6 }}>
            {ongletsResumes.map(({ id, libelle, resume }) => {
              const actif = onglet === id
              return (
                <button key={id} type="button" role="tab" aria-selected={actif} onClick={() => changerOnglet(id)}
                  title={resume}
                  style={{
                    padding: '6px 14px', cursor: 'pointer', marginBottom: -1, whiteSpace: 'nowrap', minHeight: 0,
                    borderRadius: '3px 3px 0 0', fontSize: 13, fontWeight: 600,
                    color: actif ? 'var(--affaire-accent, #2A8A4E)' : '#5E5854',
                    border: actif ? '1px solid var(--affaire-accent, #2A8A4E)' : '0.5px solid rgba(0,0,0,0.10)',
                    borderTop: actif ? '3px solid var(--affaire-accent, #2A8A4E)' : '0.5px solid rgba(0,0,0,0.10)',
                    borderBottom: actif ? '1px solid #FAF7F2' : '1px solid var(--affaire-accent, #2A8A4E)',
                    backgroundColor: actif ? '#FAF7F2' : '#FBFAF8',
                  }}>
                  {libelle}
                </button>
              )
            })}
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', marginLeft: 'auto', padding: '5px 0' }}>
            {!lectureSeule && onglet === 'marches' && (
              <button
                type="button" onClick={annuler} disabled={!libelleRetour}
                title={libelleRetour ? `Annuler : ${libelleRetour} (⌘Z)` : 'Annuler (⌘Z)'}
                aria-label={libelleRetour ? `Annuler la ${libelleRetour}` : 'Annuler'}
                style={{
                  width: 28, height: 28, padding: 0, minHeight: 0, minWidth: 0, borderRadius: 2,
                  border: '0.5px solid rgba(0,0,0,0.12)', backgroundColor: 'white',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: '#5E5854', cursor: libelleRetour ? 'pointer' : 'not-allowed', opacity: libelleRetour ? 1 : 0.4,
                }}
              >
                <Undo2 size={13} strokeWidth={1.25} />
              </button>
            )}
            {onglet === 'marches' && <BoutonFiltre filtre={filter} onChange={setFilter} />}
            {/* L'export reste ; ajouter une ligne ou une fiche, non */}
            <button
              onClick={() => setExportPdfOuvert(true)}
              title="Choisir les onglets, le format et les informations, avec un aperçu"
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                padding: '5px 10px', borderRadius: 2, minHeight: 0,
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
                padding: '5px 10px', borderRadius: 2, minHeight: 0,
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
                padding: '5px 10px', borderRadius: 2, minHeight: 0,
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
                padding: '5px 12px', borderRadius: 2, minHeight: 0,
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
            modifierMarche={modifierMarche}
          />
        )}
        {onglet === 'fin' && situationsDisponibles && (
          <OngletFinChantier suivi={suivi} lectureSeule={lectureSeule} modifierMarche={modifierMarche} />
        )}

        {/* Table */}
        {onglet === 'marches' && <ColonnesTravaux.Provider value={colonnesAffichees}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', margin: '0 0 0 0' }}>
          <TableHeader tva={tva} regroupees={regroupees} onBasculer={basculerRegroupement} />
          {erreurStatut && (
            <p role="alert" style={{ margin: 0, padding: '8px 20px', fontSize: 12, color: '#B8412C', backgroundColor: '#FDF2EF' }}>
              {erreurStatut}
            </p>
          )}
          {erreurDevis && (
            <p role="alert" style={{ margin: 0, padding: '8px 20px', fontSize: 12, color: '#B8412C', backgroundColor: '#FDF2EF', display: 'flex', gap: 10 }}>
              <span style={{ flex: 1 }}>{erreurDevis}</span>
              <button type="button" onClick={() => setErreurDevis(null)} aria-label="Fermer le message"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#B8412C', padding: 0, minHeight: 0 }}>
                <X size={14} />
              </button>
            </p>
          )}
          <div ref={liste} style={{ flex: 1, overflowY: 'auto', scrollbarGutter: 'stable', padding: '12px 6px' }}>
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
                  marge={marge}
                  filter={filter}
                  onAdd={lectureSeule ? undefined : handleAdd}
                  onEdit={lectureSeule ? undefined : handleEdit}
                  onDelete={lectureSeule ? undefined : handleDelete}
                  onOpenFtm={handleOpenFtm}
                  onChangerStatut={lectureSeule ? undefined : changerStatut}
                  onBasculerComptee={lectureSeule ? undefined : basculerCompteeLigne}
                  onVoirDevis={(l) => setDevisOuvertId(l.id)}
                  onJoindreDevis={lectureSeule ? undefined : joindreDevisLigne}
                  affaireId={affaireId}
                  navigate={navigate}
                />
              ))
            )}
          </div>
        </div>

        {/* Totaux sticky */}
        {lots.length > 0 && <TotalsRow totaux={totaux} lots={lots} marge={marge} regroupees={regroupees} onBasculer={basculerRegroupement} />}
        </ColonnesTravaux.Provider>}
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

      {ligneDevis && (
        <VisionneuseDevis
          key={ligneDevis.devis_chemin}
          ligne={ligneDevis}
          lire={lireDevis}
          onFermer={fermerDevis}
          onRemplacer={lectureSeule ? undefined : (fichier) => joindreDevis(ligneDevis.id, fichier)}
          onRetirer={lectureSeule ? undefined : () => retirerDevis(ligneDevis.id)}
        />
      )}

      <ExportFinancierModal
        open={exportPdfOuvert}
        onClose={fermerExportPdf}
        affaire={affaire}
        tableau={tableau}
        suivi={suivi}
        situationsDisponibles={situationsDisponibles}
        regroupees={regroupees}
        onBasculerRegroupement={basculerRegroupement}
        onExportExcel={lotsReels.length > 0 ? () => { exporterExcel(); fermerExportPdf() } : undefined}
      />

      {margeOuverte && (
        <ModaleMarge
          marge={marge}
          lotsAuDela={lotsAuDela.map(l => ({ id: l.id, libelle: `${libelleNumeroLot(l)} (${pct(l.delta_pct)})` }))}
          onEnregistrer={enregistrerMarge}
          onFermer={() => setMargeOuverte(false)}
        />
      )}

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

      {ligneASupprimer && (
        <ModaleConfirmation
          danger
          titre="Supprimer cette ligne ?"
          texte={ligneASupprimer.devis_chemin
            ? 'La ligne sortira du suivi financier et des totaux du lot, avec le devis qui lui est joint. Cette suppression est définitive.'
            : 'La ligne sortira du suivi financier et des totaux du lot. Cette suppression est définitive.'}
          details={
            <>
              <p style={{ margin: 0, fontWeight: 500 }}>
                {[ligneASupprimer.reference, ligneASupprimer.intitule].filter(Boolean).join(' · ') || 'Ligne sans intitulé'}
              </p>
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#5E5854' }}>
                {[
                  (() => { const lot = lotsReels.find(l => l.id === ligneASupprimer.lot_id); return lot ? libelleNumeroLot(lot) : 'Sans lot attribué' })(),
                  CAT[ligneASupprimer.categorie]?.label,
                  STATUT[ligneASupprimer.statut]?.label,
                ].filter(Boolean).join(' · ')}
              </p>
              <p style={{ margin: '6px 0 0', fontSize: 14, fontWeight: 600, color: '#1F1B17', fontVariantNumeric: 'tabular-nums' }}>
                {euro(ligneASupprimer.montant_ht)
                  ? `${ligneASupprimer.montant_ht > 0 ? '+' : ''}${euro(ligneASupprimer.montant_ht)} HT`
                  : 'Montant non renseigné'}
              </p>
              {erreurSuppressionLigne && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: '#B8412C' }}>{erreurSuppressionLigne}</p>}
            </>
          }
          libelle="Supprimer la ligne"
          onConfirmer={supprimerLigne}
          onAnnuler={() => { setLigneASupprimer(null); setErreurSuppressionLigne(null) }}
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
