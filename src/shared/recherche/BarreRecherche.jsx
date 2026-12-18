import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Search, Lock, X, Settings2, LayoutGrid } from 'lucide-react'
import { useAuth } from '../../core/auth/useAuth'
import { getAllModules } from '../../modules/manifest'
import { ICONES_MODULES } from '../icones/iconesModules'
import { IconeTableauDeBord } from '../icones/IconesAffaire'
import { CATALOGUE } from './catalogue'
import { chercherEntrees, adresseEntree, porteeDeLAdresse, affaireDeLAdresse } from './rechercheLogique'
import { RechercheContexte } from './rechercheContexte'

// ─── Rechercher un réglage, depuis le bandeau du haut ───────────────────────
//
// Au portail et dans une affaire. La liste se resserre à chaque lettre (sans
// majuscules ni accents, synonymes compris : `catalogue.js`) ; ↑ ↓ Entrée
// Échap, ⌘K / Ctrl+K pour y venir de n'importe où. Choisir mène à la page et
// ouvre la fenêtre (`useOuvertureRecherche`). Ce que le compte ne peut pas
// modifier reste visible, en gris, avec la raison. C'est un menu déroulant :
// il se referme au clic à côté (convention de l'agence).

const ORANGE = '#E8602C'
const VERT = '#2A8A4E'

const iconeDuModule = Object.fromEntries(getAllModules().map((m) => [m.path, ICONES_MODULES[m.icon]]))

function IconeEntree({ entree, couleur }) {
  const Icone = entree.module ? iconeDuModule[entree.module]
    : entree.portee === 'portail' ? (entree.chemin ? LayoutGrid : Settings2)
      : IconeTableauDeBord
  return Icone ? <Icone size={20} color={couleur} /> : <Settings2 size={18} color={couleur} />
}

export function BarreRecherche() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { estAgence, accesGestion, accesFacturation, accesOutils, estAdmin } = useAuth()
  const { affaire } = useContext(RechercheContexte)
  const idListe = useId()
  const boite = useRef(null)
  const champ = useRef(null)
  const [saisie, setSaisie] = useState('')
  const [ouvert, setOuvert] = useState(false)
  const [actif, setActif] = useState(0)

  const portee = porteeDeLAdresse(pathname)
  const affaireId = affaireDeLAdresse(pathname)
  // La page de l'affaire n'a pas encore dit ses droits : tout paraît permis
  // un instant, la page elle-même refuse ce qu'il faut
  const infos = affaire?.affaireId === affaireId ? affaire : null
  const couleur = portee === 'affaire' && infos?.periode === 'chantier' ? VERT : ORANGE

  const contexte = useMemo(() => ({
    portee,
    estAgence,
    periode: infos?.periode ?? null,
    canEdit: infos ? infos.canEdit : true,
    peutModifierFiche: infos ? infos.peutModifierFiche : true,
    acces: { gestion: accesGestion === true, facturation: accesFacturation === true, outils: accesOutils !== false, admin: estAdmin === true },
  }), [portee, estAgence, infos, accesGestion, accesFacturation, accesOutils, estAdmin])

  const resultats = useMemo(
    () => (saisie.trim() ? chercherEntrees(CATALOGUE, saisie, contexte) : []),
    [saisie, contexte],
  )

  // ⌘K / Ctrl+K : la barre, de n'importe où
  useEffect(() => {
    if (!portee) return undefined
    const clavier = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        champ.current?.focus()
        champ.current?.select()
        setOuvert(true)
      }
    }
    window.addEventListener('keydown', clavier)
    return () => window.removeEventListener('keydown', clavier)
  }, [portee])

  useEffect(() => {
    if (!ouvert) return undefined
    const dehors = (e) => { if (!boite.current?.contains(e.target)) setOuvert(false) }
    document.addEventListener('pointerdown', dehors)
    return () => document.removeEventListener('pointerdown', dehors)
  }, [ouvert])

  useEffect(() => {
    if (!ouvert) return
    document.getElementById(`${idListe}-${actif}`)?.scrollIntoView({ block: 'nearest' })
  }, [actif, ouvert, idListe])

  if (!portee) return null

  const choisir = (r) => {
    if (!r?.permise) return
    setOuvert(false)
    setSaisie('')
    champ.current?.blur()
    navigate(adresseEntree(r.entree, affaireId))
  }

  const clavier = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((i) => Math.min(i + 1, resultats.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { if (resultats[actif]) { e.preventDefault(); choisir(resultats[actif]) } }
    else if (e.key === 'Escape') {
      e.stopPropagation()
      if (saisie) setSaisie('')
      else { setOuvert(false); champ.current?.blur() }
    }
  }

  const mac = typeof navigator !== 'undefined' && /Mac|iPad|iPhone/.test(navigator.platform ?? '')

  return (
    <div ref={boite} style={{ position: 'relative', width: 'clamp(170px, 28vw, 360px)', flexShrink: 1, minWidth: 0 }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <Search size={15} color="#9C9591" style={{ position: 'absolute', left: 10, pointerEvents: 'none' }} />
        <input
          ref={champ} type="search" role="combobox" autoComplete="off" spellCheck={false}
          aria-label="Rechercher un réglage" aria-expanded={ouvert} aria-controls={idListe} aria-autocomplete="list"
          aria-activedescendant={ouvert && resultats[actif] ? `${idListe}-${actif}` : undefined}
          value={saisie}
          placeholder={portee === 'affaire' ? 'Rechercher un réglage…' : 'Rechercher…'}
          onChange={(e) => { setSaisie(e.target.value); setActif(0); setOuvert(true) }}
          onFocus={() => setOuvert(true)}
          onKeyDown={clavier}
          className="jga-recherche-champ"
          style={{
            width: '100%', height: 36, minHeight: 0, boxSizing: 'border-box', WebkitAppearance: 'none', appearance: 'none',
            padding: '0 58px 0 32px', color: '#1F1B17',
            border: `0.5px solid ${ouvert ? couleur : 'rgba(0,0,0,0.15)'}`, borderRadius: 3,
            background: ouvert ? 'white' : '#FAF7F2', outline: 'none',
          }}
        />
        {saisie ? (
          <button type="button" onClick={() => { setSaisie(''); champ.current?.focus() }} aria-label="Effacer la recherche"
            style={{ position: 'absolute', right: 4, minHeight: 0, minWidth: 0, background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 6, display: 'flex' }}>
            <X size={14} />
          </button>
        ) : (
          <kbd aria-hidden style={{
            position: 'absolute', right: 8, pointerEvents: 'none', fontSize: 10, color: '#9C9591',
            border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 3, padding: '1px 5px', fontFamily: 'inherit', background: 'white',
          }}>{mac ? '⌘K' : 'Ctrl K'}</kbd>
        )}
      </div>

      {ouvert && (
        <div
          id={idListe} role="listbox" aria-label="Réglages trouvés"
          style={{
            position: 'absolute', top: 40, right: 0, zIndex: 1000,
            width: 'min(460px, calc(100vw - 24px))', maxHeight: '62vh', overflowY: 'auto',
            background: 'white', border: '0.5px solid rgba(0,0,0,0.15)', borderTop: `2px solid ${couleur}`, borderRadius: 3,
            boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
          }}
        >
          {!saisie.trim() ? (
            <p style={{ margin: 0, padding: '14px 16px', fontSize: 12, color: '#5E5854', lineHeight: 1.5 }}>
              {portee === 'affaire'
                ? 'Tapez ce que vous cherchez dans cette affaire : « TVA », « congés », « export », « marge », « présences »…'
                : 'Tapez ce que vous cherchez : « nouvelle affaire », « carnet »… Les réglages d’une affaire se cherchent une fois dans l’affaire.'}
            </p>
          ) : resultats.length === 0 ? (
            <p style={{ margin: 0, padding: '14px 16px', fontSize: 12, color: '#5E5854' }}>
              Aucun réglage ne correspond à « {saisie.trim()} ».
            </p>
          ) : resultats.map((r, i) => (
            <div
              key={`${r.entree.titre}|${r.entree.lieu}`}
              id={`${idListe}-${i}`} role="option" aria-selected={i === actif} aria-disabled={!r.permise}
              onPointerEnter={() => setActif(i)}
              onClick={() => choisir(r)}
              title={r.raison ?? undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, padding: '7px 14px',
                cursor: r.permise ? 'pointer' : 'default',
                background: i === actif ? (r.permise ? 'rgba(0,0,0,0.045)' : 'rgba(0,0,0,0.025)') : 'white',
                borderLeft: `3px solid ${i === actif && r.permise ? couleur : 'transparent'}`,
                opacity: r.permise ? 1 : 0.55,
              }}
            >
              <span style={{ width: 22, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                <IconeEntree entree={r.entree} couleur={r.permise ? couleur : '#9C9591'} />
              </span>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 13, fontWeight: 500, color: '#1F1B17' }}>{r.entree.titre}</span>
                <span style={{ fontSize: 11, color: '#9C9591', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {r.entree.lieu}
                </span>
                {r.raison && (
                  <span style={{ fontSize: 11, color: '#92400E', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Lock size={11} /> {r.raison}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
