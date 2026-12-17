import { useCallback, useEffect, useState } from 'react'
import { BellRing, BellOff, Check, Send } from 'lucide-react'
import { ACCENT } from './constantes'
import { etatNotifications, activerNotifications, desactiverNotifications, envoyerEssai } from './notificationsPush'

// Les notifications de cet appareil : chacun les active sur son téléphone
// ou son ordinateur. Le matin du jour prévu, une notification par échéance
// à facturer (api/facturations-du-jour.js).

const TEXTES = {
  'sans-cle': 'Les notifications ne sont pas encore configurées sur le site (variables Vercel).',
  installer: 'Sur iPhone ou iPad, ajoutez d’abord l’app à l’écran d’accueil (bouton Partager → « Sur l’écran d’accueil »), puis ouvrez-la depuis son icône.',
  impossible: 'Ce navigateur ne reçoit pas de notifications. Essayez Chrome, Edge ou Safari à jour.',
  refusees: 'Les notifications ont été refusées sur cet appareil : autorisez-les dans les réglages du navigateur (ou de l’iPhone), puis revenez ici.',
}

export function BlocNotifications() {
  const [etat, setEtat] = useState(null)
  const [enCours, setEnCours] = useState(false)
  const [message, setMessage] = useState(null)

  // L'état relu réinscrit l'abonnement en base ; un échec s'affiche
  const relire = useCallback(() => etatNotifications()
    .then((r) => { setEtat(r.etat); if (r.erreur) setMessage({ ok: false, texte: r.erreur }) })
    .catch(() => setEtat('impossible')), [])
  useEffect(() => { relire() }, [relire])

  const agir = async (action, reussite) => {
    setEnCours(true); setMessage(null)
    try {
      const r = await action()
      setMessage({ ok: true, texte: typeof reussite === 'function' ? reussite(r) : reussite })
    } catch (e) {
      setMessage({ ok: false, texte: e?.message ?? String(e) })
    }
    await relire()
    setEnCours(false)
  }

  const bouton = (couleur, plein) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36, padding: '0 12px', borderRadius: 3,
    fontSize: 12, fontWeight: 600, cursor: enCours ? 'default' : 'pointer', opacity: enCours ? 0.6 : 1,
    border: plein ? 'none' : `0.5px solid ${couleur === ACCENT ? ACCENT : 'rgba(0,0,0,0.15)'}`,
    background: plein ? couleur : 'white', color: plein ? 'white' : couleur,
  })

  if (etat === null) return null

  return (
    <section style={{ background: 'white', border: '0.5px solid rgba(0,0,0,0.08)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#1F1B17', display: 'flex', alignItems: 'center', gap: 8 }}>
        <BellRing size={16} style={{ color: ACCENT }} /> Notifications sur cet appareil
      </h2>
      {TEXTES[etat] && <p style={{ margin: 0, fontSize: 12, color: '#5E5854', lineHeight: 1.5 }}>{TEXTES[etat]}</p>}
      {etat === 'inactives' && (
        <>
          <p style={{ margin: 0, fontSize: 12, color: '#5E5854', lineHeight: 1.5 }}>Le matin du jour prévu, une notification annonce chaque facturation à lancer.</p>
          <div>
            <button type="button" disabled={enCours} onClick={() => agir(activerNotifications, 'Notifications activées sur cet appareil.')} style={bouton(ACCENT, true)}>
              <BellRing size={14} /> Recevoir les notifications sur cet appareil
            </button>
          </div>
        </>
      )}
      {etat === 'actives' && (
        <>
          <p style={{ margin: 0, fontSize: 12, color: ACCENT, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} /> Activées sur cet appareil</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={enCours} onClick={() => agir(envoyerEssai, (n) => `Essai envoyé (${n} notification${n > 1 ? 's' : ''}) : elle doit apparaître dans quelques secondes.`)} style={bouton(ACCENT, false)}>
              <Send size={14} /> Envoyer un essai
            </button>
            <button type="button" disabled={enCours} onClick={() => agir(desactiverNotifications, 'Notifications désactivées sur cet appareil.')} style={bouton('#5E5854', false)}>
              <BellOff size={14} /> Désactiver
            </button>
          </div>
        </>
      )}
      {message && <p role={message.ok ? 'status' : 'alert'} style={{ margin: 0, fontSize: 12, color: message.ok ? '#2A8A4E' : '#B8412C' }}>{message.texte}</p>}
    </section>
  )
}
