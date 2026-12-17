import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, ReceiptEuro } from 'lucide-react'
import { ACCENT } from './constantes'
import { chargerFacturation, MESSAGE_MIGRATION } from './facturationDonnees'
import { echeancesFacturation, etatEcheance, listesFacturation, ETATS } from './facturationLogique'
import { grilleMois, parJour, ecartJours, equipeParAffaire } from '../gestion/gestionLogique'
import { aujourdhuiLocal } from '../gestion/manifest'
import { formatEurosCentimes } from '../shared/montants'
import { ModaleFacturation } from './ModaleFacturation'
import { BlocNotifications } from './BlocNotifications'
import { signalerFacturation } from './useCompteFacturation'

// ─── Facturation (bulle 05 de l'accueil) ─────────────────────────────────────
//
// Conception : docs/superpowers/specs/2026-12-17-facturation-design.md.
// Les échéances cochées « à facturer » dans les plannings de toutes les
// affaires : calendrier du mois, et à côté ce qui est à facturer, à venir et
// déjà traité. Toucher une échéance ouvre sa fiche (`ModaleFacturation`).
// Personnel administratif, associés et administrateur (migration 091).

const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']
const PAR_CASE = 3
const A_VENIR_JOURS = 60
const TRAITEES_MONTREES = 15

const nomMois = (annee, mois) => new Date(annee, mois - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
const dateCourte = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

function Bascule({ actif, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={actif}
      style={{
        minHeight: 34, padding: '0 12px', borderRadius: 17, fontSize: 12, fontWeight: 600, cursor: 'pointer',
        border: actif ? 'none' : '0.5px solid rgba(0,0,0,0.15)', background: actif ? ACCENT : 'white', color: actif ? 'white' : '#5E5854',
      }}>
      {children}
    </button>
  )
}

function Ronds({ equipe = [], taille }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
      {equipe.map((p, i) => (
        <span key={p.id} title={`${p.nom}${p.proprietaire ? ' (responsable)' : ''}`}
          style={{
            width: taille, height: taille, borderRadius: '50%', flexShrink: 0,
            background: p.proprietaire ? ACCENT : '#9C9591', color: 'white',
            fontSize: Math.round(taille * (p.initiales.length > 2 ? 0.34 : 0.42)), fontWeight: 600, lineHeight: 1,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            border: '1.5px solid white', marginLeft: i === 0 ? 0 : -Math.round(taille * 0.3),
            position: 'relative', zIndex: equipe.length - i,
          }}>
          {p.initiales}
        </span>
      ))}
    </span>
  )
}

/** Une échéance : liseré de la couleur de son état. */
function Echeance({ ev, etat, equipe, compact, onOuvrir, detail }) {
  const e = ETATS[etat]
  const barre = etat === 'facturee' || etat === 'non-facturee'
  return (
    <button type="button" onClick={(x) => { x.stopPropagation(); onOuvrir(ev) }}
      title={`${ev.affaire.code_affaire ?? ''} · ${ev.affaire.nom ?? ''} — ${ev.libelle} · ${e.libelle}`}
      style={{
        display: 'flex', flexDirection: 'column', gap: compact ? 1 : 3, width: '100%', minWidth: 0, textAlign: 'left', cursor: 'pointer',
        padding: compact ? '3px 4px' : '7px 9px', border: 'none', borderLeft: `3px solid ${e.couleur}`,
        background: e.fond, fontSize: compact ? 11 : 12, color: '#1F1B17', lineHeight: 1.3,
      }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <span style={{ fontWeight: 700, flexShrink: 0, textDecoration: barre ? 'line-through' : 'none', textDecorationColor: 'rgba(0,0,0,0.3)' }}>{ev.affaire.code_affaire}</span>
        {!compact && <span style={{ color: '#5E5854', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.affaire.nom}</span>}
        <span style={{ flex: 1 }} />
        {equipe?.length > 0 && <Ronds equipe={equipe} taille={compact ? 16 : 20} />}
      </span>
      <span style={compact
        ? { color: '#5E5854', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
        : { color: '#1F1B17', fontWeight: 500 }}>
        {ev.libelle}{ev.semaine ? ` · S${ev.semaine}` : ''}
      </span>
      {detail && <span style={{ fontSize: 11, color: '#9C9591' }}>{detail}</span>}
    </button>
  )
}

function Liste({ titre, compte, couleur, vide, children }) {
  return (
    <section style={{ background: 'white', border: '0.5px solid rgba(0,0,0,0.08)', padding: '12px 14px' }}>
      <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 600, color: '#1F1B17', display: 'flex', alignItems: 'center', gap: 8 }}>
        {titre}
        {compte > 0 && <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 11, background: couleur, color: 'white', fontSize: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{compte}</span>}
      </h2>
      {compte === 0 ? <p style={{ margin: 0, fontSize: 13, color: '#9C9591' }}>{vide}</p>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>}
    </section>
  )
}

const libelleOrigine = (ev) => (ev.origine === 'etude' ? 'étude' : 'chantier')

function detailTraitee(ev) {
  const s = ev.suivi
  if (s.statut === 'non_facturee') return ['Ne pas facturer', s.note].filter(Boolean).join(' · ')
  return ['Facturée', s.facture_le && `le ${new Date(`${s.facture_le}T00:00:00`).toLocaleDateString('fr-FR')}`, s.numero_facture, s.montant_ht != null && `${formatEurosCentimes(s.montant_ht)} HT`]
    .filter(Boolean).join(' · ')
}

export default function FacturationPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const aujourdhui = aujourdhuiLocal()
  const [mois, setMois] = useState(() => ({ annee: +aujourdhui.slice(0, 4), mois: +aujourdhui.slice(5, 7) }))
  const [donnees, setDonnees] = useState(null)
  const [erreur, setErreur] = useState(null)
  const [origines, setOrigines] = useState({ etude: true, chantier: true })
  const [jourOuvert, setJourOuvert] = useState(null)
  const [toutesTraitees, setToutesTraitees] = useState(false)

  const recharger = useCallback(() => chargerFacturation().then(setDonnees).catch((e) => setErreur(e?.message ?? String(e))), [])
  useEffect(() => { recharger() }, [recharger])

  const echeances = useMemo(() => (donnees?.disponible
    ? echeancesFacturation(donnees).filter((ev) => origines[ev.origine])
    : []), [donnees, origines])
  const profils = useMemo(() => Object.fromEntries((donnees?.profils ?? []).map((p) => [p.id, p])), [donnees])
  const equipes = useMemo(() => equipeParAffaire(donnees?.collaborateurs, profils), [donnees, profils])
  const listes = useMemo(() => listesFacturation(echeances, aujourdhui), [echeances, aujourdhui])
  const aVenir = listes.aVenir.filter((ev) => ecartJours(aujourdhui, ev.date) <= A_VENIR_JOURS)
  const jours = useMemo(() => parJour(echeances), [echeances])
  const grille = grilleMois(mois.annee, mois.mois)

  // L'échéance ouverte est dans l'adresse : une notification y mène
  const cleOuverte = params.get('echeance')
  const ouverte = cleOuverte && donnees?.disponible
    ? echeancesFacturation(donnees).find((ev) => ev.cle === cleOuverte) ?? null
    : null
  const ouvrir = (ev) => setParams({ echeance: ev.cle })
  const fermer = useCallback(() => setParams({}, { replace: true }), [setParams])

  const decaler = (n) => setMois(({ annee, mois: m }) => {
    const d = new Date(annee, m - 1 + n, 1)
    return { annee: d.getFullYear(), mois: d.getMonth() + 1 }
  })

  if (erreur) return <p role="alert" style={{ padding: 24, fontSize: 13, color: '#B8412C' }}>Lecture impossible : {erreur}</p>

  return (
    <div style={{ padding: '20px 24px 40px', display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 1500, margin: '0 auto' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ width: 40, height: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `linear-gradient(135deg, ${ACCENT} 0%, #8CC3C1 100%)`, flexShrink: 0 }}>
          <ReceiptEuro size={22} color="white" strokeWidth={1.5} />
        </span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ margin: 0, fontFamily: "'Archivo', sans-serif", fontSize: 22, fontWeight: 500, color: '#1F1B17' }}>Facturation</h1>
          <p style={{ margin: 0, fontSize: 12, color: '#9C9591' }}>Les échéances des plannings cochées « à facturer », toutes affaires</p>
        </div>
        {donnees?.disponible && (
          <div style={{ display: 'flex', gap: 8 }}>
            <Bascule actif={origines.etude} onClick={() => setOrigines((o) => ({ ...o, etude: !o.etude }))}>Étude</Bascule>
            <Bascule actif={origines.chantier} onClick={() => setOrigines((o) => ({ ...o, chantier: !o.chantier }))}>Chantier</Bascule>
          </div>
        )}
      </header>

      {!donnees && <p style={{ fontSize: 13, color: '#9C9591' }}>Chargement…</p>}
      {donnees && !donnees.disponible && (
        <p role="status" style={{ margin: 0, fontSize: 13, color: '#92400E', background: '#FFFBEB', border: '0.5px solid #F59E0B', padding: '10px 14px', maxWidth: 760 }}>{MESSAGE_MIGRATION}</p>
      )}

      {donnees?.disponible && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
          <section style={{ flex: '1 1 640px', minWidth: 0, background: 'white', border: '0.5px solid rgba(0,0,0,0.08)' }}>
            <header style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '0.5px solid rgba(0,0,0,0.08)' }}>
              <h2 style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 600, color: '#1F1B17', textTransform: 'capitalize' }}>{nomMois(mois.annee, mois.mois)}</h2>
              <button type="button" onClick={() => decaler(-1)} aria-label="Mois précédent" style={{ width: 36, height: 36, border: '0.5px solid rgba(0,0,0,0.15)', background: 'white', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ChevronLeft size={18} /></button>
              <button type="button" onClick={() => setMois({ annee: +aujourdhui.slice(0, 4), mois: +aujourdhui.slice(5, 7) })} style={{ minHeight: 36, padding: '0 12px', border: '0.5px solid rgba(0,0,0,0.15)', background: 'white', cursor: 'pointer', fontSize: 12 }}>Aujourd’hui</button>
              <button type="button" onClick={() => decaler(1)} aria-label="Mois suivant" style={{ width: 36, height: 36, border: '0.5px solid rgba(0,0,0,0.15)', background: 'white', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ChevronRight size={18} /></button>
            </header>
            <div role="grid" aria-label="Calendrier du mois" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
              {JOURS.map((j) => (
                <div key={j} role="columnheader" style={{ padding: '6px 6px', fontSize: 11, fontWeight: 600, color: '#9C9591', textTransform: 'uppercase', letterSpacing: '0.05em', borderBottom: '0.5px solid rgba(0,0,0,0.08)' }}>{j}</div>
              ))}
              {grille.flat().map((c, i) => {
                const evs = jours.get(c.date) ?? []
                const deplie = jourOuvert === c.date
                const visibles = deplie ? evs : evs.slice(0, PAR_CASE)
                const estAujourdhui = c.date === aujourdhui
                return (
                  <div key={c.date} role="gridcell" aria-label={dateCourte(c.date)}
                    style={{
                      minHeight: 96, padding: 4, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0,
                      borderRight: i % 7 < 6 ? '0.5px solid rgba(0,0,0,0.06)' : 'none', borderBottom: '0.5px solid rgba(0,0,0,0.06)',
                      background: i % 7 >= 5 ? '#FAF7F2' : 'white', opacity: c.duMois ? 1 : 0.45,
                    }}>
                    <span style={{
                      alignSelf: 'flex-start', minWidth: 22, height: 22, padding: '0 4px', borderRadius: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, fontWeight: estAujourdhui ? 700 : 500, color: estAujourdhui ? 'white' : '#5E5854', background: estAujourdhui ? ACCENT : 'transparent',
                    }}>{+c.date.slice(8, 10)}</span>
                    {visibles.map((ev) => (
                      <Echeance key={ev.cle} ev={ev} etat={etatEcheance(ev, aujourdhui)} equipe={equipes.get(ev.affaire.id)} compact onOuvrir={ouvrir} />
                    ))}
                    {evs.length > PAR_CASE && (
                      <button type="button" onClick={() => setJourOuvert(deplie ? null : c.date)}
                        style={{ border: 'none', background: 'none', padding: '2px 4px', fontSize: 11, color: ACCENT, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}>
                        {deplie ? 'Réduire' : `+ ${evs.length - PAR_CASE} autre${evs.length - PAR_CASE > 1 ? 's' : ''}`}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
            <p style={{ margin: 0, padding: '8px 14px', fontSize: 11, color: '#9C9591', borderTop: '0.5px solid rgba(0,0,0,0.06)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {Object.entries(ETATS).map(([code, e]) => (
                <span key={code} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 3, height: 12, background: e.couleur }} /> {e.libelle}
                </span>
              ))}
              <span>Études : le vendredi de la semaine prévue.</span>
            </p>
          </section>

          <aside style={{ flex: '1 1 300px', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Liste titre="À facturer" compte={listes.aFacturer.length} couleur={ETATS['a-facturer'].couleur} vide="Rien à facturer pour l’instant.">
              {listes.aFacturer.map((ev) => {
                const retard = ecartJours(ev.date, aujourdhui)
                return (
                  <Echeance key={ev.cle} ev={ev} etat="a-facturer" equipe={equipes.get(ev.affaire.id)} onOuvrir={ouvrir}
                    detail={`${dateCourte(ev.date)} · ${retard === 0 ? 'aujourd’hui' : `depuis ${retard} j`} · ${libelleOrigine(ev)}`} />
                )
              })}
            </Liste>
            <Liste titre={<>À venir <span style={{ fontSize: 12, fontWeight: 400, color: '#9C9591' }}>· {A_VENIR_JOURS} jours</span></>}
              compte={aVenir.length} couleur={ACCENT} vide={`Aucune facturation prévue dans les ${A_VENIR_JOURS} jours.`}>
              {aVenir.map((ev) => {
                const dans = ecartJours(aujourdhui, ev.date)
                return (
                  <Echeance key={ev.cle} ev={ev} etat="a-venir" equipe={equipes.get(ev.affaire.id)} onOuvrir={ouvrir}
                    detail={`${dateCourte(ev.date)} · ${dans === 1 ? 'demain' : `dans ${dans} j`} · ${libelleOrigine(ev)}`} />
                )
              })}
            </Liste>
            <Liste titre="Traitées" compte={listes.traitees.length} couleur="#9C9591" vide="Aucune échéance traitée.">
              {(toutesTraitees ? listes.traitees : listes.traitees.slice(0, TRAITEES_MONTREES)).map((ev) => (
                <Echeance key={ev.cle} ev={ev} etat={etatEcheance(ev, aujourdhui)} onOuvrir={ouvrir}
                  detail={`${dateCourte(ev.date)} · ${detailTraitee(ev)}`} />
              ))}
              {listes.traitees.length > TRAITEES_MONTREES && (
                <button type="button" onClick={() => setToutesTraitees((t) => !t)}
                  style={{ border: 'none', background: 'none', padding: '4px 0', fontSize: 12, color: ACCENT, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}>
                  {toutesTraitees ? 'Réduire' : `Voir les ${listes.traitees.length}`}
                </button>
              )}
            </Liste>
            <BlocNotifications />
          </aside>
        </div>
      )}

      {ouverte && (
        <ModaleFacturation key={ouverte.cle} echeance={ouverte} profils={profils}
          onFermer={fermer}
          onEnregistre={() => { fermer(); recharger(); signalerFacturation() }}
          onOuvrirPlanning={(ev) => navigate(`/affaires/${ev.affaire.id}/${ev.origine === 'etude' ? 'planning-etude' : 'planning-chantier'}`)} />
      )}
    </div>
  )
}
