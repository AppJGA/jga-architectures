import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ExternalLink, AlertTriangle } from 'lucide-react'
import { ACCENT } from './constantes'
import { ETATS, etatEcheance, ligneSuivi } from './facturationLogique'
import { enregistrerSuivi, annulerSuivi } from './facturationDonnees'
import { aujourdhuiLocal } from '../gestion/manifest'

// ─── Fiche d'une échéance à facturer ─────────────────────────────────────────
//
// L'administration y note la suite donnée : facturée (date, n°, montant HT,
// tous facultatifs) ou « ne pas facturer ». Revenir à « À facturer » retire
// le suivi. Fenêtre fermée par ✕, Annuler ou Échap seulement (règle de
// l'agence : jamais au clic à côté).

const CHOIX = [
  ['', 'À facturer'],
  ['facturee', 'Facturée'],
  ['non_facturee', 'Ne pas facturer'],
]

const etiquette = { display: 'block', fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#9C9591', marginBottom: 5 }
const champ = { width: '100%', boxSizing: 'border-box', fontSize: 14, padding: '9px 10px', border: '0.5px solid rgba(0,0,0,0.2)', borderRadius: 3, background: 'white', color: '#1F1B17' }
const dateLongue = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '')
const montantSaisi = (v) => (v == null ? '' : String(v).replace('.', ','))

export function ModaleFacturation({ echeance: ev, profils, onFermer, onEnregistre, onOuvrirPlanning }) {
  const suivi = ev.suivi
  const [statut, setStatut] = useState(suivi?.statut ?? '')
  const [factureLe, setFactureLe] = useState(suivi?.facture_le ?? aujourdhuiLocal())
  const [numero, setNumero] = useState(suivi?.numero_facture ?? '')
  const [montant, setMontant] = useState(montantSaisi(suivi?.montant_ht))
  const [note, setNote] = useState(suivi?.note ?? '')
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)

  useEffect(() => {
    const echap = (e) => { if (e.key === 'Escape' && !enCours) onFermer() }
    window.addEventListener('keydown', echap)
    return () => window.removeEventListener('keydown', echap)
  }, [onFermer, enCours])

  const etat = ETATS[etatEcheance(ev, aujourdhuiLocal())]
  const auteur = suivi?.traite_par ? profils?.[suivi.traite_par] : null
  const nomAuteur = auteur ? [auteur.prenom, auteur.nom].filter(Boolean).join(' ') : null

  const enregistrer = async () => {
    setEnCours(true); setErreur(null)
    try {
      if (statut === '') {
        if (suivi) await annulerSuivi(suivi.id)
      } else {
        const { erreur: e, ligne } = ligneSuivi(ev, { statut, factureLe, numero, montant, note })
        if (e) { setErreur(e); setEnCours(false); return }
        await enregistrerSuivi(ligne)
      }
      onEnregistre()
    } catch (e) {
      setErreur(e?.message ?? String(e))
      setEnCours(false)
    }
  }

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,18,16,0.38)', zIndex: 300, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 'calc(env(safe-area-inset-top) + 24px) 16px 24px', overflowY: 'auto' }}>
      <div role="dialog" aria-modal="true" aria-label="Suivi de la facturation"
        style={{ background: 'white', width: '100%', maxWidth: 540, borderTop: `3px solid ${ACCENT}`, boxShadow: '0 24px 60px -24px rgba(31,27,23,0.55)' }}>
        <header style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '16px 20px', borderBottom: '0.5px solid rgba(0,0,0,0.08)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 12, color: '#5E5854' }}><strong style={{ color: '#1F1B17' }}>{ev.affaire.code_affaire}</strong> {ev.affaire.nom}</p>
            <p style={{ margin: '3px 0 0', fontSize: 17, fontWeight: 600, color: '#1F1B17' }}>{ev.libelle}</p>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#5E5854' }}>
              {ev.origine === 'etude' ? 'Planning d’étude' : 'Planning chantier'} · prévue {ev.semaine ? `en S${ev.semaine}, soit au plus tard le ` : 'le '}{dateLongue(ev.date)}
            </p>
          </div>
          <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 700, padding: '3px 8px', color: etat.couleur, background: etat.fond, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{etat.libelle}</span>
          <button type="button" onClick={onFermer} aria-label="Fermer" style={{ width: 34, height: 34, flexShrink: 0, border: 'none', background: 'none', cursor: 'pointer', color: '#5E5854', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={18} /></button>
        </header>

        <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {ev.horsPlanning && (
            <p style={{ margin: 0, display: 'flex', gap: 8, fontSize: 12, color: '#92400E', background: '#FFFBEB', border: '0.5px solid #F59E0B', padding: '8px 10px' }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              Cette échéance n’est plus cochée « à facturer » dans le planning (décochée ou supprimée) : elle reste ici pour l’historique, à sa date d’alors.
            </p>
          )}

          <div>
            <span style={etiquette}>Suite donnée</span>
            <div role="radiogroup" aria-label="Suite donnée" style={{ display: 'flex', gap: 6 }}>
              {CHOIX.map(([code, nom]) => (
                <button key={code} type="button" role="radio" aria-checked={statut === code} onClick={() => setStatut(code)}
                  style={{ flex: 1, minHeight: 40, borderRadius: 3, cursor: 'pointer', fontSize: 13, fontWeight: 600, border: statut === code ? 'none' : '0.5px solid rgba(0,0,0,0.15)', background: statut === code ? ACCENT : 'white', color: statut === code ? 'white' : '#5E5854' }}>
                  {nom}
                </button>
              ))}
            </div>
          </div>

          {statut === 'facturee' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
              <div>
                <label style={etiquette} htmlFor="fact-date">Facturée le</label>
                <input id="fact-date" type="date" value={factureLe ?? ''} onChange={(e) => setFactureLe(e.target.value)} style={champ} />
              </div>
              <div>
                <label style={etiquette} htmlFor="fact-numero">N° de facture</label>
                <input id="fact-numero" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="F-2026-112" style={champ} />
              </div>
              <div>
                <label style={etiquette} htmlFor="fact-montant">Montant HT (€)</label>
                <input id="fact-montant" inputMode="decimal" value={montant} onChange={(e) => setMontant(e.target.value)} placeholder="12 500,00" style={champ} />
              </div>
            </div>
          )}

          {statut !== '' && (
            <div>
              <label style={etiquette} htmlFor="fact-note">Note</label>
              <textarea id="fact-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2}
                placeholder={statut === 'non_facturee' ? 'Pourquoi : compris dans la phase suivante…' : 'Facultatif'}
                style={{ ...champ, resize: 'vertical', fontFamily: 'inherit' }} />
            </div>
          )}

          {suivi && (
            <p style={{ margin: 0, fontSize: 12, color: '#9C9591' }}>
              Noté{nomAuteur ? ` par ${nomAuteur}` : ''} le {new Date(suivi.updated_at ?? suivi.created_at).toLocaleDateString('fr-FR')}.
            </p>
          )}

          {erreur && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#B8412C' }}>{erreur}</p>}
        </div>

        <footer style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 20px 16px', borderTop: '0.5px solid rgba(0,0,0,0.08)', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => onOuvrirPlanning(ev)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 38, padding: '0 4px', border: 'none', background: 'none', color: ACCENT, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Ouvrir le planning <ExternalLink size={13} />
          </button>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onFermer} style={{ minHeight: 38, padding: '0 14px', border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 3, background: 'white', color: '#374151', fontSize: 13, cursor: 'pointer' }}>Annuler</button>
          <button type="button" onClick={enregistrer} disabled={enCours}
            style={{ minHeight: 38, padding: '0 16px', border: 'none', borderRadius: 3, background: ACCENT, color: 'white', fontSize: 13, fontWeight: 600, cursor: 'pointer', opacity: enCours ? 0.6 : 1 }}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
