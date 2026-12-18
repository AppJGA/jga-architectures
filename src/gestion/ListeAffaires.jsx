import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search, RefreshCw, ExternalLink, Plus } from 'lucide-react'
import { useAffairesNotion, creerFicheNotion, lierFicheNotion } from '../shared/notion/affairesNotion'
import { rapprocherAffaires, filtrerLignes, comptesParFiltre, FILTRES, referenceDepuisCode } from '../shared/notion/affairesNotionLogique'
import { lienCarte } from '../shared/notion/echeancesNotion'
import { MarqueNotion } from '../shared/notion/MarqueNotion'
import { initialesPersonne } from '../shared/initiales'
import { chargerAffairesPortail } from './gestionDonnees'
import { ACCENT } from './manifest'

// ─── Liste des affaires ──────────────────────────────────────────────────────
//
// Toutes les affaires de la base Notion « Atelier ETUDE & CHANTIER », même
// celles qui n'ont pas encore d'affaire dans le portail, rapprochées de
// celles du portail (`rapprocherAffaires` : fiche liée, sinon même numéro).
// Une affaire du portail s'ouvre ; une fiche seule se crée dans le portail
// (fenêtre « Nouvelle affaire » remplie) ; une affaire absente de Notion y
// reçoit sa fiche. Notion reste la référence : rien d'autre n'y est écrit.

const ROUGE = '#B8412C'
const GRILLE = 'minmax(0, 2fr) minmax(0, 1.1fr) minmax(0, 1.1fr) 96px minmax(0, 1.9fr) 32px'
const heure = (d) => d?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const cleId = (id) => String(id ?? '').replace(/-/g, '').toLowerCase()

function Etiquettes({ valeurs, alerte = [] }) {
  if (!valeurs?.length) return <span style={{ fontSize: 12, color: '#C9C3BD' }}>—</span>
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
      {valeurs.map((v) => {
        const rouge = alerte.includes(v)
        return (
          <span key={v} style={{
            fontSize: 10.5, lineHeight: '16px', padding: '0 6px', borderRadius: 2, whiteSpace: 'nowrap',
            background: rouge ? '#FDF2EF' : '#F3F0EC', color: rouge ? ROUGE : '#5E5854', border: rouge ? `0.5px solid ${ROUGE}` : 'none',
          }}>{v}</span>
        )
      })}
    </div>
  )
}

function Pastilles({ fiche, membres }) {
  if (!fiche) return null
  const personnes = [
    ...fiche.associes.map((id) => ({ id, associe: true })),
    ...fiche.collaborateurs.filter((id) => !fiche.associes.includes(id)).map((id) => ({ id, associe: false })),
  ].map((p) => ({ ...p, nom: membres.get(cleId(p.id)) })).filter((p) => p.nom)
  if (!personnes.length) return <span style={{ fontSize: 12, color: '#C9C3BD' }}>—</span>
  return (
    <div style={{ display: 'flex' }}>
      {personnes.map((p, i) => {
        const sigle = initialesPersonne({ prenom: p.nom })
        return (
          <span key={p.id} title={`${p.nom}${p.associe ? ' (associé responsable)' : ''}`} style={{
            width: 26, height: 26, borderRadius: '50%', border: '2px solid white', marginLeft: i ? -7 : 0,
            background: p.associe ? ACCENT : '#D8D2CB', color: p.associe ? 'white' : '#3F3A36',
            fontSize: sigle.length > 2 ? 8.5 : 10, fontWeight: 500, display: 'flex', alignItems: 'center', justifyContent: 'center',
            position: 'relative', zIndex: 10 - i, flexShrink: 0,
          }}>{sigle}</span>
        )
      })}
    </div>
  )
}

const boutonAction = (couleur) => ({
  display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 30, padding: '0 10px', borderRadius: 2,
  border: `0.5px solid ${couleur}`, background: 'white', color: couleur, fontSize: 12, fontWeight: 500, cursor: 'pointer', whiteSpace: 'nowrap',
})

function CellulePortail({ ligne, notionLu, onCreerFiche, enCours, erreur }) {
  const navigate = useNavigate()
  const { affaire, fiche, etat } = ligne
  if (etat === 'notion') {
    return (
      <button type="button" style={boutonAction(ACCENT)} onClick={() => navigate(`/dashboard?notion=${fiche.id}`)}
        title="Ouvre « Nouvelle affaire » remplie depuis cette fiche">
        <Plus size={13} /> Créer dans le portail
      </button>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minWidth: 0 }}>
      <button type="button" onClick={() => navigate(`/affaires/${affaire.id}`)} title="Ouvrir l’affaire"
        style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', fontSize: 13, color: '#1F1B17', maxWidth: '100%' }}>
        <strong style={{ fontWeight: 600 }}>{affaire.code_affaire}</strong>
        {affaire.nom && <span style={{ color: '#5E5854' }}> · {affaire.nom}</span>}
      </button>
      {etat === 'portail-seul' && notionLu && (
        <button type="button" disabled={enCours} onClick={onCreerFiche} style={{ ...boutonAction('#37352F'), opacity: enCours ? 0.5 : 1 }}
          title={`Crée la fiche « ${referenceDepuisCode(affaire.code_affaire)} » dans Notion`}>
          <MarqueNotion /> {enCours ? 'Création…' : 'Créer la fiche Notion'}
        </button>
      )}
      {erreur && <span style={{ fontSize: 11, color: ROUGE }}>{erreur}</span>}
    </div>
  )
}

export default function ListeAffaires() {
  const notion = useAffairesNotion()
  const [affaires, setAffaires] = useState(null)
  const [erreurPortail, setErreurPortail] = useState(null)
  const [filtre, setFiltre] = useState('toutes')
  const [saisie, setSaisie] = useState('')
  const [creations, setCreations] = useState({})   // affaire id → 'en-cours' | message d'erreur

  const chargerPortail = useCallback(() => chargerAffairesPortail()
    .then((a) => { setAffaires(a); setErreurPortail(null) })
    .catch((e) => setErreurPortail(e?.message ?? 'Lecture impossible')), [])
  useEffect(() => { chargerPortail() }, [chargerPortail])

  const notionLu = notion.etat === 'ok'
  const lignes = useMemo(() => rapprocherAffaires(notionLu ? notion.fiches : [], affaires ?? []), [notionLu, notion.fiches, affaires])
  const comptes = useMemo(() => comptesParFiltre(lignes), [lignes])
  // Sans Notion, les filtres n'ont pas de sens : tout le portail
  const filtreEffectif = notionLu ? filtre : 'toutes'
  const visibles = useMemo(() => filtrerLignes(lignes, filtreEffectif, saisie), [lignes, filtreEffectif, saisie])
  const membres = useMemo(() => new Map((notion.equipe ?? []).map((m) => [cleId(m.id), m.nom])), [notion.equipe])

  const creerFiche = async (affaire) => {
    setCreations((c) => ({ ...c, [affaire.id]: 'en-cours' }))
    try {
      const fiche = await creerFicheNotion(affaire)
      await lierFicheNotion(affaire.id, fiche.id)
      setCreations((c) => ({ ...c, [affaire.id]: undefined }))
      await Promise.all([notion.recharger(), chargerPortail()])
    } catch (e) {
      setCreations((c) => ({ ...c, [affaire.id]: `Notion a refusé la fiche (${e?.message ?? 'erreur'}).` }))
    }
  }

  const chargement = affaires == null && !erreurPortail
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 1200 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
          <Search size={15} color="#9C9591" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
          <input value={saisie} onChange={(e) => setSaisie(e.target.value)} placeholder="Rechercher (numéro, nom, maître d’ouvrage)…"
            aria-label="Rechercher une affaire"
            style={{ width: '100%', minHeight: 38, padding: '0 10px 0 32px', fontSize: 13, border: '0.5px solid rgba(0,0,0,0.2)', borderRadius: 3, background: 'white' }} />
        </div>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: '#9C9591', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <MarqueNotion />
          {notion.etat === 'chargement' ? 'Lecture de Notion…' : notionLu ? `Notion lu à ${heure(notion.lueLe)}` : 'Notion ne répond pas'}
        </span>
        <button type="button" onClick={() => notion.recharger()} disabled={notion.etat === 'chargement'}
          style={{ ...boutonAction(ACCENT), minHeight: 34 }}>
          <RefreshCw size={13} /> Actualiser depuis Notion
        </button>
      </div>

      {notion.etat === 'indisponible' && (
        <p style={{ margin: 0, padding: '8px 12px', fontSize: 12, background: '#FFFBEB', color: '#92400E', border: '0.5px solid #F2D49B' }}>
          Notion ne répond pas : seules les affaires du portail sont listées. Réessayez avec « Actualiser depuis Notion ».
        </p>
      )}
      {notionLu && !notion.complete && (
        <p style={{ margin: 0, padding: '8px 12px', fontSize: 12, background: '#FFFBEB', color: '#92400E', border: '0.5px solid #F2D49B' }}>
          Notion n’a pas rendu toutes ses fiches (plus de 2 000) : la liste est incomplète.
        </p>
      )}
      {erreurPortail && <p style={{ margin: 0, fontSize: 12, color: ROUGE }}>Affaires du portail illisibles : {erreurPortail}</p>}

      <div role="tablist" style={{ display: 'flex', gap: 18, borderBottom: '0.5px solid rgba(0,0,0,0.12)', flexWrap: 'wrap' }}>
        {FILTRES.filter((f) => notionLu || f.id === 'toutes').map((f) => {
          const actif = filtreEffectif === f.id
          return (
            <button key={f.id} type="button" role="tab" aria-selected={actif} onClick={() => setFiltre(f.id)}
              style={{
                border: 'none', background: 'none', padding: '8px 0', marginBottom: -0.5, cursor: 'pointer', fontSize: 13,
                color: actif ? ACCENT : '#5E5854', fontWeight: actif ? 600 : 400, borderBottom: `2px solid ${actif ? ACCENT : 'transparent'}`,
              }}>
              {f.libelle} <span style={{ fontSize: 11, color: '#9C9591', fontWeight: 400 }}>{comptes[f.id]}</span>
            </button>
          )
        })}
      </div>

      <div style={{ background: 'white', border: '0.5px solid rgba(0,0,0,0.08)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: GRILLE, gap: 12, padding: '8px 16px', borderBottom: '0.5px solid rgba(0,0,0,0.08)' }}>
          {['Affaire dans Notion', 'Phase', 'Statut', 'Équipe', 'Dans le portail', ''].map((t, i) => (
            <span key={i} style={{ fontSize: 10, fontWeight: 500, color: 'var(--jga-beige)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>{t}</span>
          ))}
        </div>
        {chargement || (notion.etat === 'chargement' && !notion.fiches.length) ? (
          <p style={{ margin: 0, padding: 16, fontSize: 13, color: '#9C9591' }}>Chargement…</p>
        ) : visibles.length === 0 ? (
          <p style={{ margin: 0, padding: 16, fontSize: 13, color: '#9C9591' }}>Aucune affaire.</p>
        ) : visibles.map((ligne) => (
          <div key={ligne.cle} style={{ display: 'grid', gridTemplateColumns: GRILLE, gap: 12, padding: '10px 16px', alignItems: 'center', borderBottom: '0.5px solid rgba(0,0,0,0.05)' }}>
            <div style={{ minWidth: 0 }}>
              {ligne.fiche ? (
                <>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#1F1B17' }}>{ligne.fiche.reference || 'Sans référence'}</p>
                  {ligne.fiche.moa && <p style={{ margin: 0, fontSize: 11.5, color: '#5E5854' }}>{ligne.fiche.moa}</p>}
                </>
              ) : (
                <p style={{ margin: 0, fontSize: 12, fontStyle: 'italic', color: notionLu ? '#92400E' : '#9C9591' }}>
                  {notionLu ? 'Absente de Notion' : '—'}
                </p>
              )}
            </div>
            <Etiquettes valeurs={ligne.fiche?.phases} />
            <Etiquettes valeurs={ligne.fiche?.statuts} alerte={['Urgent', 'Point requis']} />
            <Pastilles fiche={ligne.fiche} membres={membres} />
            <CellulePortail ligne={ligne} notionLu={notionLu}
              enCours={creations[ligne.affaire?.id] === 'en-cours'}
              erreur={creations[ligne.affaire?.id] !== 'en-cours' ? creations[ligne.affaire?.id] : null}
              onCreerFiche={() => creerFiche(ligne.affaire)} />
            {ligne.fiche ? (
              <a href={ligne.fiche.url ?? lienCarte(ligne.fiche.id)} target="_blank" rel="noreferrer" title="Ouvrir la fiche dans Notion"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, color: '#9C9591' }}>
                <ExternalLink size={14} />
              </a>
            ) : <span />}
          </div>
        ))}
      </div>
    </div>
  )
}
