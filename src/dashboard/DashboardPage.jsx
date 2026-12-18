import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search, Trash2, Lock } from 'lucide-react'
import { useAffaires } from '../shared/hooks/useAffaires'
import { useAuth } from '../core/auth/useAuth'
import { AffaireCard } from './AffaireCard'
import { AffaireFormModal } from './AffaireFormModal'
import { useOuvertureRecherche } from '../shared/recherche/useOuvertureRecherche'

// Cadence de la cascade d'entrée, et rang au-delà duquel elle ne s'allonge plus.
// Le design échelonne 8 cartes ; sans plafond, une agence à trente affaires
// attendrait une seconde et demie avant de voir la dernière.
const CADENCE = 0.055
const RANG_MAX = 12
const delai = (rang) => `${(Math.min(rang, RANG_MAX) * CADENCE).toFixed(3)}s`

export function DashboardPage() {
  const { affaires, affairesNonAutorisees, loading, error, horsLigne, createAffaire, deleteAffaire } = useAffaires()
  // L'administrateur (068, 069) voit le portail d'un collaborateur, mais les
  // affaires des autres ne lui sont pas fermées
  const { estAdmin } = useAuth()
  const [search, setSearch] = useState('')
  // `?notion=<page>` : « Créer dans le portail » de la liste des affaires de
  // la gestion d'agence — la fenêtre s'ouvre sur cette fiche Notion
  const [params, setParams] = useSearchParams()
  const notionInitial = params.get('notion')
  const [modalOuverte, setModalOpen] = useState(false)
  const modalOpen = modalOuverte || !!notionInitial
  const fermerModal = () => {
    setModalOpen(false)
    if (notionInitial) setParams((p) => { p.delete('notion'); return p }, { replace: true })
  }
  const [deletingAffaire, setDeletingAffaire] = useState(null)
  // Recherche du bandeau : « Nouvelle affaire »
  useOuvertureRecherche({ 'nouvelle-affaire': () => setModalOpen(true) })

  const filtered = affaires.filter(a =>
    !search ||
    a.nom?.toLowerCase().includes(search.toLowerCase()) ||
    a.moa_nom?.toLowerCase().includes(search.toLowerCase()) ||
    a.code_affaire?.toLowerCase().includes(search.toLowerCase())
  )

  // Le rang vient de la liste complète, pas de la liste filtrée : sinon taper
  // dans la recherche changerait l'animation-delay des cartes déjà à l'écran,
  // ce qui rejouerait leur entrée à chaque frappe.
  const rangs = new Map(affaires.map((a, i) => [a.id, i]))

  const handleSave = async (data, options) => {
    try {
      await createAffaire(data, options)
    } catch (err) {
      console.error('Erreur création affaire:', err.message)
    }
    fermerModal()
  }

  const handleDeleteAffaire = async (id) => {
    try {
      await deleteAffaire(id)
      setDeletingAffaire(null)
    } catch (err) {
      console.error('Erreur suppression:', err.message)
    }
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 256 }}>
        <div style={{
          width: 28, height: 28, borderRadius: '50%',
          border: '2px solid var(--jga-orange-light)',
          borderTopColor: 'var(--jga-orange)',
          animation: 'spin 0.8s linear infinite',
        }} />
      </div>
    )
  }

  // Sans réseau et sans liste gardée : le dire, plutôt que « 0 affaire »
  if (horsLigne) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 256, gap: 8, padding: '0 16px', textAlign: 'center' }}>
        <p style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>Pas de réseau, et pas encore de liste des affaires sur cet appareil.</p>
        <p style={{ fontSize: 13, color: '#5E5854', maxWidth: 460, lineHeight: 1.5 }}>
          Ouvrez une fois le portail avec du réseau : il restera ensuite consultable sans, comme chaque affaire ouverte.
        </p>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 256, gap: 8 }}>
        <p style={{ fontSize: 13, color: '#B8412C' }}>Erreur de connexion à la base de données.</p>
        <p style={{ fontSize: 11, color: 'var(--jga-beige)' }}>
          Vérifiez vos variables d'environnement Supabase dans le fichier .env
        </p>
      </div>
    )
  }

  return (
    <>
      <div style={{ padding: '20px 24px', overflowY: 'auto', height: '100%' }}>
        {/* Header */}
        <div className="jga-entree-entete" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
          <div>
            <h1 style={{ fontSize: 16, fontWeight: 500, color: '#1F1B17', fontFamily: "'Archivo', sans-serif" }}>Portail d’affaires</h1>
            <p style={{ fontSize: 12, color: 'var(--jga-beige)', marginTop: 2 }}>
              {affaires.length} affaire{affaires.length > 1 ? 's' : ''}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={13}
                style={{
                  position: 'absolute', left: 10, top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--jga-beige)', pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                placeholder="Rechercher..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{
                  paddingLeft: 30, paddingRight: 12, paddingTop: 7, paddingBottom: 7,
                  border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2,
                  fontSize: 12, color: '#1F1B17', backgroundColor: 'white',
                  outline: 'none', width: 180,
                }}
              />
            </div>

            <button
              onClick={() => setModalOpen(true)}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '8px 16px', borderRadius: 3, border: 'none',
                backgroundColor: 'var(--jga-orange)', color: 'white',
                fontSize: 13, fontWeight: 500, cursor: 'pointer',
              }}
            >
              <Plus size={14} />
              Nouvelle affaire
            </button>
          </div>
        </div>

        {/* Grid */}
        {filtered.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: 8 }}>
            <p style={{ fontSize: 13, fontWeight: 500, color: '#5E5854' }}>Aucune affaire</p>
            <p style={{ fontSize: 11, color: 'var(--jga-beige)' }}>
              {search ? 'Aucun résultat pour cette recherche.' : 'Cliquez sur "Nouvelle affaire" pour commencer.'}
            </p>
          </div>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
            gap: 12,
          }}>
            {filtered.map(affaire => (
              <AffaireCard
                key={affaire.id}
                affaire={affaire}
                isAuthorized={true}
                delai={delai(rangs.get(affaire.id) ?? 0)}
                // La corbeille : responsable ou administrateur, la base refusant les autres
                onDeleteRequest={affaire.peutSupprimer ? setDeletingAffaire : undefined}
              />
            ))}
          </div>
        )}

        {/* Section affaires non autorisées */}
        {affairesNonAutorisees.length > 0 && (
          <>
            <div
              className="jga-entree-entete"
              style={{
                display: 'flex', alignItems: 'center', gap: 12, margin: '28px 0 16px',
                animationDelay: delai(affaires.length),
              }}
            >
              <div style={{ flex: 1, height: '0.5px', background: 'rgba(0,0,0,0.1)' }} />
              <span style={{
                fontSize: 11, fontWeight: 500, color: '#9C9591',
                letterSpacing: '0.05em', textTransform: 'uppercase',
                display: 'flex', alignItems: 'center', gap: 6,
              }}>
                {!estAdmin && <Lock size={11} />}
                Autres affaires de l'agence ({affairesNonAutorisees.length})
              </span>
              <div style={{ flex: 1, height: '0.5px', background: 'rgba(0,0,0,0.1)' }} />
            </div>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
              gap: 12,
            }}>
              {affairesNonAutorisees.map((affaire, i) => (
                <AffaireCard
                  key={affaire.id}
                  affaire={affaire}
                  isAuthorized={false}
                  modifiable={estAdmin}
                  delai={delai(affaires.length + 1 + i)}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {modalOpen && (
        <AffaireFormModal
          affaire={null}
          onSave={handleSave}
          onClose={fermerModal}
          affairesExistantes={[...affaires, ...affairesNonAutorisees]}
          notionInitial={notionInitial}
        />
      )}

      {deletingAffaire && (
        <div
          style={{
            position: 'fixed', inset: 0,
            backgroundColor: 'rgba(0,0,0,0.4)',
            zIndex: 200,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '24px 16px',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              backgroundColor: 'white',
              borderRadius: 0, padding: '28px 32px',
              maxWidth: 440, width: '100%',
              border: '0.5px solid rgba(0,0,0,0.08)',
            }}
          >
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 16 }}>
              <div style={{
                width: 40, height: 40, borderRadius: 2, flexShrink: 0,
                backgroundColor: 'rgba(184,65,44,0.10)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Trash2 size={18} color="#B8412C" />
              </div>
              <div>
                <p style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17', marginBottom: 4 }}>
                  Supprimer l'affaire ?
                </p>
                <p style={{ fontSize: 12, color: '#9C9591' }}>
                  {deletingAffaire.code_affaire} — {deletingAffaire.nom}
                </p>
              </div>
            </div>

            <p style={{ fontSize: 13, color: '#5E5854', lineHeight: 1.6, marginBottom: 24 }}>
              Cette action est <strong>irréversible</strong>. Toutes les données liées à cette affaire
              seront définitivement supprimées : plannings, comptes rendus, suivi financier, FTM, etc.
            </p>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDeletingAffaire(null)}
                style={{
                  padding: '8px 16px', borderRadius: 2,
                  border: '0.5px solid rgba(0,0,0,0.15)',
                  backgroundColor: 'transparent', fontSize: 13, cursor: 'pointer',
                }}
              >
                Annuler
              </button>
              <button
                onClick={() => handleDeleteAffaire(deletingAffaire.id)}
                style={{
                  padding: '8px 16px', borderRadius: 2,
                  border: 'none', backgroundColor: '#B8412C',
                  color: 'white', fontSize: 13, fontWeight: 500, cursor: 'pointer',
                }}
              >
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
