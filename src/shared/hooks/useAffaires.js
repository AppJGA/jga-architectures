import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../core/supabase/client'
import { photosDeLAffaire, nettoyerFichiers } from '../../modules/chantier/comptes-rendus/photosStockage'
import { useAuth } from '../../core/auth/useAuth'
import { erreurColonnesHT, sansColonnesHT } from '../montants'
import { erreurPortable, sansPortable } from '../telephones'
import { erreurCadastre, sansReferences } from '../../affaire/cadastreLogique'
import { ecrireAvecReplis } from '../repliColonnes'
import { echecDeReseau } from '../../core/auth/sessionHorsLigne'
import { creerFicheNotion, lierFicheNotion, erreurNotionPage, sansNotionPage } from '../notion/affairesNotion'

// La table `affaires` porte des montants : un compte extérieur la lit par une
// vue allégée (migration 051), qui ne montre ni enveloppe ni honoraires.
const sourceAffaires = (estAgence) => (estAgence ? 'affaires' : 'affaires_resume')

const AFFAIRE_FIELDS = [
  'code_affaire', 'nom', 'phase', 'avancement',
  'moa_nom', 'moa_adresse', 'moa_telephone', 'moa_telephone_portable', 'moa_email',
  'projet_adresse', 'projet_commune', 'projet_code_postal',
  'cadastre_section', 'cadastre_parcelle', 'cadastre_superficie', 'cadastre_references', 'terrain_statut',
  'viab_voirie', 'viab_electricite', 'viab_gaz',
  'viab_assainissement', 'viab_eaux_pluviales', 'viab_courants_faibles',
  'doc_cadastre', 'doc_geometre', 'doc_etude_sol', 'doc_servitudes',
  'enveloppe_ttc', 'montant_travaux_ttc', 'honoraires_ttc',
  'enveloppe_ht', 'montant_travaux_ht', 'honoraires_ht',
  'surface_plancher', 'surface_habitable', 'surface_terrain', 'cos_autorise',
  'taux_tva', 'seuil_aleas_pct',
  'date_esq', 'date_avp', 'date_pro', 'date_dce',
  'date_depot_pc', 'date_obtention_pc', 'date_demarrage_travaux', 'date_livraison',
  'programme_imperatifs', 'programme_interdits', 'programme_prestations', 'notes',
  'photo_url', 'notion_page_id',
]

function buildPayload(formData) {
  const payload = {}
  AFFAIRE_FIELDS.forEach(f => {
    if (formData[f] !== undefined) payload[f] = formData[f]
  })
  return payload
}

// Colonnes que la base peut ne pas avoir encore : HT (064), portable du
// maître d'ouvrage et références cadastrales (076), fiche Notion (097)
const REPLIS_AFFAIRE = [
  [erreurColonnesHT, sansColonnesHT],
  [erreurPortable, sansPortable],
  [erreurCadastre, sansReferences],
  [erreurNotionPage, sansNotionPage],
]

export function useAffaires() {
  // L'utilisateur est lu sur l'appareil (useAuth), pas demandé au serveur :
  // sans réseau, la liste gardée doit pouvoir s'afficher
  const { estAgence, estAdmin, user } = useAuth()
  const userId = user?.id
  const [affaires, setAffaires] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  // Pas de réseau et aucune liste gardée sur l'appareil
  const [horsLigne, setHorsLigne] = useState(false)

  const refetch = useCallback(async () => {
    if (!userId) return

    // 1. Toutes les affaires
    const { data: allAffaires, error: affairesError } = await supabase
      .from(sourceAffaires(estAgence))
      .select('*')
      .order('created_at', { ascending: false })

    if (affairesError) {
      if (echecDeReseau(affairesError, navigator.onLine)) setHorsLigne(true)
      else setError(affairesError.message)
      return
    }
    setHorsLigne(false)

    if (!allAffaires?.length) {
      setAffaires([]); setError(null); return
    }

    const affaireIds = allAffaires.map(a => a.id)

    // 2. Collaborateurs (sans jointure profiles pour éviter le 406)
    const { data: collabData } = await supabase
      .from('affaire_collaborateurs')
      .select('affaire_id, user_id, role')
      .in('affaire_id', affaireIds)

    // 3. IDs des affaires où l'utilisateur est autorisé
    const authorizedIds = new Set(
      (collabData ?? [])
        .filter(c => c.user_id === userId)
        .map(c => c.affaire_id)
    )

    // 4. Profils chargés séparément
    const userIds = [...new Set((collabData ?? []).map(c => c.user_id))]
    let profilesMap = {}
    if (userIds.length > 0) {
      const { data: profilesData } = await supabase
        .from('profiles')
        .select('id, prenom, nom')
        .in('id', userIds)
      profilesMap = Object.fromEntries(
        (profilesData ?? []).map(p => [p.id, p])
      )
    }

    // 5. Enrichissement + flag isAuthorized
    // Le portail range les affaires comme pour tout collaborateur (les
    // siennes d'abord, les autres en gris), administrateur compris ; la
    // corbeille suit la base : responsable, ou administrateur (069)
    const enriched = allAffaires.map(a => ({
      ...a,
      isAuthorized: authorizedIds.has(a.id),
      peutSupprimer: estAdmin || (collabData ?? []).some(c => c.affaire_id === a.id && c.user_id === userId && c.role === 'proprietaire'),
      affaire_collaborateurs: (collabData ?? [])
        .filter(c => c.affaire_id === a.id)
        .map(c => ({
          ...c,
          profiles: profilesMap[c.user_id] ?? { prenom: '?', nom: '?' },
        })),
    }))

    setAffaires(enriched)
    setError(null)
  }, [estAgence, estAdmin, userId])

  useEffect(() => {
    refetch().finally(() => setLoading(false))
  }, [refetch])

  // `creerFiche` : Notion lu en entier et sans fiche de ce numéro (décidé par
  // `correspondanceCreation`) — la fiche est créée, sans bloquer l'affaire
  const createAffaire = async (formData, { creerFiche = false } = {}) => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Non authentifié')

    const inserer = (payload) => supabase.from('affaires').insert([payload]).select().single()
    const { data: newAffaire, error: affaireError } = await ecrireAvecReplis(inserer, buildPayload(formData), REPLIS_AFFAIRE)
    if (affaireError) throw affaireError

    const { error: collabError } = await supabase
      .from('affaire_collaborateurs')
      .upsert(
        [{ affaire_id: newAffaire.id, user_id: user.id, role: 'proprietaire' }],
        { onConflict: 'affaire_id,user_id' }
      )
    if (collabError) {
      console.error('Assignation proprio échouée:', collabError.message)
    }

    if (creerFiche) {
      try {
        const fiche = await creerFicheNotion(newAffaire)
        await lierFicheNotion(newAffaire.id, fiche.id)
      } catch (e) {
        // La liste des affaires de la gestion d'agence la montrera
        // « absente de Notion », avec de quoi créer la fiche
        console.warn('Fiche Notion non créée :', e?.message ?? e)
      }
    }

    await refetch()
    return newAffaire
  }

  const updateAffaire = async (id, formData) => {
    const { data: { user } } = await supabase.auth.getUser()
    // Ensure current user is assigned before attempting the RLS-protected update
    await supabase
      .from('affaire_collaborateurs')
      .upsert(
        [{ affaire_id: id, user_id: user.id, role: 'proprietaire' }],
        { onConflict: 'affaire_id,user_id' }
      )
    const ecrire = (payload) => supabase.from('affaires').update(payload).eq('id', id)
    const { error } = await ecrireAvecReplis(ecrire, buildPayload(formData), REPLIS_AFFAIRE)
    if (error) throw error
    await refetch()
  }

  const deleteAffaire = async (id) => {
    const affaire = affaires.find(a => a.id === id)
    if (affaire?.photo_url) {
      try {
        const parts = affaire.photo_url.split('/affaires-photos/')
        if (parts.length > 1) {
          await supabase.storage.from('affaires-photos').remove([parts[1].split('?')[0]])
        }
      } catch (e) {
        console.warn('Suppression photo storage:', e)
      }
    }
    // Les photos de chantier partent en cascade avec l'affaire ; leurs
    // fichiers, eux, ne s'effacent que par l'API du stockage
    const photosChantier = await photosDeLAffaire(id).catch((e) => {
      console.warn('Photos de l’affaire :', e)
      return []
    })
    const { error } = await supabase.from('affaires').delete().eq('id', id)
    if (error) throw error
    await nettoyerFichiers(photosChantier)
    await refetch()
  }

  return {
    affaires: affaires.filter(a => a.isAuthorized),
    affairesNonAutorisees: affaires.filter(a => !a.isAuthorized),
    loading, error, horsLigne,
    refetch, createAffaire, updateAffaire, deleteAffaire,
  }
}

export function useAffaire(id) {
  const { estAgence } = useAuth()
  const [affaire, setAffaire] = useState(null)
  const [loading, setLoading] = useState(true)
  // Sans réseau, une affaire jamais ouverte sur cet appareil n'a pas de copie
  const [horsLigne, setHorsLigne] = useState(false)
  const [introuvable, setIntrouvable] = useState(false)

  const refetch = useCallback(async () => {
    if (!id) return
    const { data, error } = await supabase.from(sourceAffaires(estAgence)).select('*').eq('id', id).single()
    if (data) setAffaire(data)
    setHorsLigne(!data && echecDeReseau(error, navigator.onLine))
    setIntrouvable(!data && !!error && !echecDeReseau(error, navigator.onLine))
  }, [id, estAgence])

  useEffect(() => {
    if (!id) return
    setLoading(true)
    refetch().finally(() => setLoading(false))
  }, [id, refetch])

  const updateAffaire = useCallback(async (data) => {
    const { error } = await ecrireAvecReplis((ligne) => supabase.from('affaires').update(ligne).eq('id', id), data, REPLIS_AFFAIRE)
    if (!error) await refetch()
    return { error }
  }, [id, refetch])

  return { affaire, loading, horsLigne, introuvable, updateAffaire, refetch }
}
