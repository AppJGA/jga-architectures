import { createContext, useEffect, useState } from 'react'
import { supabase, viderMemoireDonnees } from '../supabase/client'
import { utilisateurDeSessionGardee, echecDeReseau } from './sessionHorsLigne'

export const AuthContext = createContext(null)

// Type de compte (migration 050) : « agence » ouvre toute l'application,
// « extérieur » n'en voit que les comptes rendus des affaires où il est invité.
// La base tranche de toute façon ; ici, il s'agit seulement de ne pas montrer
// des portes qui se refermeraient.
//
// Le dernier type connu est gardé sur l'appareil : sans réseau (visite de
// chantier), l'écran ne se réduit pas faute d'avoir pu lire le profil.
const CLE_TYPE = 'jga.type_compte'

function lireGarde(userId) {
  try {
    const garde = JSON.parse(localStorage.getItem(CLE_TYPE) ?? 'null')
    return garde?.id === userId ? garde : null
  } catch { return null }
}

const typeGarde = (userId) => lireGarde(userId)?.type ?? null
// null : jamais su sur cet appareil (profil pas encore lu)
const associeGarde = (userId) => (typeof lireGarde(userId)?.associe === 'boolean' ? lireGarde(userId).associe : null)
const adminGarde = (userId) => lireGarde(userId)?.admin === true
const administratifGarde = (userId) => lireGarde(userId)?.administratif === true

function garderType(userId, type, associe, admin, administratif) {
  try { localStorage.setItem(CLE_TYPE, JSON.stringify({ id: userId, type, associe, admin, administratif })) } catch { /* navigation privée */ }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [profilCharge, setProfilCharge] = useState(null)

  useEffect(() => {
    let abandon = false
    // Sans réseau, une session expirée n'est pas rendue : on garde alors
    // l'utilisateur rangé sur l'appareil (voir sessionHorsLigne.js)
    const utilisateurGarde = () => {
      try { return utilisateurDeSessionGardee(localStorage.getItem(supabase.auth.storageKey)) } catch { return null }
    }
    const appliquer = ({ data, error }) => {
      if (abandon) return
      const session = data?.session
      if (session?.user) setUser(session.user)
      else if (echecDeReseau(error, navigator.onLine)) setUser(utilisateurGarde())
      else setUser(null)
      setLoading(false)
    }
    const relire = () => supabase.auth.getSession().then(appliquer, (error) => appliquer({ data: null, error }))
    relire()
    // Le renouvellement d'un jeton expiré peut chercher le réseau 30 s : sans
    // réseau, ou s'il tarde, l'utilisateur gardé ouvre l'app tout de suite
    const ouvrirSansAttendre = () => {
      if (abandon) return
      const garde = utilisateurGarde()
      if (!garde) return
      setUser((actuel) => actuel ?? garde)
      setLoading(false)
    }
    if (navigator.onLine === false) ouvrirSansAttendre()
    const minuterie = setTimeout(ouvrirSansAttendre, 2500)

    // Seule une vraie déconnexion efface l'utilisateur : la première
    // annonce, sans session faute de réseau, est laissée à `relire`
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') setUser(null)
      else if (session?.user) setUser(session.user)
    })
    // Le réseau revient : le jeton se renouvelle
    window.addEventListener('online', relire)

    return () => {
      abandon = true
      clearTimeout(minuterie)
      subscription.unsubscribe()
      window.removeEventListener('online', relire)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    let abandon = false
    // Toutes les colonnes : `est_associe` (migration 067) peut manquer encore
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      .then(({ data, error }) => {
        if (abandon) return
        // Colonne absente (migration 050 pas encore passée) : tout le monde est
        // de l'agence, comme avant.
        const type = error || !data ? (typeGarde(user.id) ?? 'agence') : (data.type_compte ?? 'agence')
        const associe = error || !data ? (associeGarde(user.id) ?? false) : (data.est_associe === true && type === 'agence')
        const admin = error || !data ? adminGarde(user.id) : (data.est_admin === true && type === 'agence')
        // Personnel administratif (migration 091, bulle « Facturation »)
        const administratif = error || !data ? administratifGarde(user.id) : (data.est_administratif === true && type === 'agence')
        garderType(user.id, type, associe, admin, administratif)
        setProfilCharge({ ...(data ?? { id: user.id }), type_compte: type, est_associe: associe, est_admin: admin, est_administratif: administratif })
      })
    return () => { abandon = true }
  }, [user])

  // Le profil chargé ne vaut que pour l'utilisateur courant : à la
  // déconnexion, il est simplement ignoré.
  const profil = profilCharge?.id === user?.id ? profilCharge : null
  const estAgence = !user || (profil ? profil.type_compte === 'agence' : (typeGarde(user.id) ?? 'agence') === 'agence')
  // Associé (migration 067, Gestion d'agence) ; null tant que ni le profil
  // ni l'appareil ne le disent — une route réservée attend alors au lieu de
  // renvoyer à l'accueil
  const estAssocie = !user ? false : (profil ? profil.est_associe === true : associeGarde(user.id))
  // Administrateur (migration 068) : les accès d'un associé, sans en avoir
  // le titre — jamais présenté ni compté comme associé
  const estAdmin = !user ? false : (profil ? profil.est_admin === true : adminGarde(user.id))
  // Qui entre dans Gestion d'agence ; null tant qu'on ne sait pas
  const accesGestion = estAssocie === true || estAdmin ? true : estAssocie
  // Personnel administratif (migration 091) : la bulle « Facturation », que
  // les associés et l'administrateur ouvrent aussi ; null tant qu'on ne sait pas
  const estAdministratif = !user ? false : (profil ? profil.est_administratif === true : administratifGarde(user.id))
  const accesFacturation = estAdministratif || accesGestion === true ? true : accesGestion
  // Le personnel administratif seul (ni associé, ni administrateur) n'a pas
  // l'usage de la boîte à outils : elle lui est masquée (demande de l'agence)
  const accesOutils = !(estAdministratif && estAssocie !== true && !estAdmin)

  const signIn = (email, password) =>
    supabase.auth.signInWithPassword({ email, password })

  // Les données gardées pour le hors-ligne appartiennent à ce compte
  const signOut = async () => {
    const resultat = await supabase.auth.signOut()
    // Sans réseau, la déconnexion n'a pas lieu : rien n'est effacé
    if (!resultat?.error) await viderMemoireDonnees()
    return resultat
  }

  return (
    <AuthContext.Provider value={{ user, loading, profil, estAgence, estAssocie, estAdmin, accesGestion, estAdministratif, accesFacturation, accesOutils, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}
