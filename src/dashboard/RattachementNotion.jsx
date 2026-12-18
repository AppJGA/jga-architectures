import { useNavigate } from 'react-router-dom'
import { X, AlertTriangle, Link2 } from 'lucide-react'
import { ChoixAffaire } from '../shared/components/ChoixAffaire'
import { MarqueNotion } from '../shared/notion/MarqueNotion'
import { referenceDepuisCode } from '../shared/notion/affairesNotionLogique'

// ─── « Nouvelle affaire » : la fiche Notion de l'affaire ─────────────────────
//
// En tête de la fenêtre de création : choisir l'affaire parmi celles de Notion
// qui ne sont pas encore dans le portail (code, nom, maître d'ouvrage et phase
// remplis), ou taper un code — même numéro qu'une fiche : rattachée d'office ;
// aucune fiche : elle sera créée dans Notion. Un numéro déjà pris dans le
// portail bloque la création (doublon). Décisions : `correspondanceCreation`.

const ROUGE = '#B8412C'
const petit = { margin: 0, fontSize: 12, color: '#5E5854', lineHeight: 1.5 }
const bouton = {
  display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 30, padding: '0 10px', borderRadius: 2,
  border: '0.5px solid rgba(0,0,0,0.15)', background: 'white', fontSize: 12, color: '#1F1B17', cursor: 'pointer',
}

export function RattachementNotion({ notion, disponibles, choisie, correspondance, code, onChoisir, onDetacher }) {
  const navigate = useNavigate()
  const { doublon, fiche, creerFiche, numero } = correspondance

  return (
    <div style={{ marginBottom: 28, padding: '14px 16px', background: '#FAF7F2', border: '0.5px solid rgba(0,0,0,0.08)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <MarqueNotion />
        <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--jga-beige)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
          Fiche Notion de l’affaire
        </span>
      </div>

      {choisie ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'white', border: '0.5px solid rgba(0,0,0,0.1)', padding: '8px 10px' }}>
          <Link2 size={15} color="var(--jga-orange)" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: '#1F1B17' }}>{choisie.reference}</p>
            <p style={{ ...petit, fontSize: 11 }}>{[choisie.moa, choisie.phases.join(', ')].filter(Boolean).join(' · ') || 'Rattachée à cette fiche'}</p>
          </div>
          <button type="button" onClick={onDetacher} style={bouton} title="Ne plus rattacher à cette fiche">
            <X size={13} /> Détacher
          </button>
        </div>
      ) : notion.etat === 'chargement' ? (
        <p style={petit}>Lecture des affaires de Notion…</p>
      ) : notion.etat === 'indisponible' ? (
        <p style={petit}>Notion ne répond pas : l’affaire sera créée sans fiche Notion. Elle pourra l’être plus tard depuis la gestion d’agence.</p>
      ) : (
        <>
          <ChoixAffaire
            affaires={disponibles}
            valeur=""
            accent="var(--jga-orange)"
            placeholder={`Reprendre une affaire de Notion (${disponibles.length} pas encore dans le portail)…`}
            onChange={onChoisir}
          />
          {fiche ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <p style={{ ...petit, flex: 1, minWidth: 220 }}>
                Le numéro {numero} existe dans Notion : <strong>« {fiche.reference} »</strong>. L’affaire y sera rattachée.
              </p>
              <button type="button" style={bouton} onClick={() => onChoisir(fiche.id)}>Remplir depuis Notion</button>
            </div>
          ) : creerFiche ? (
            <p style={petit}>Absente de Notion : sa fiche <strong>« {referenceDepuisCode(code)} »</strong> y sera créée.</p>
          ) : (
            <p style={petit}>Choisissez l’affaire dans Notion, ou tapez plus bas un nouveau code : sa fiche Notion sera créée.</p>
          )}
        </>
      )}

      {doublon && (
        <div role="alert" style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px', background: '#FDF2EF', border: `0.5px solid ${ROUGE}` }}>
          <AlertTriangle size={15} color={ROUGE} style={{ flexShrink: 0, marginTop: 2 }} />
          <p style={{ ...petit, color: ROUGE, flex: 1 }}>
            {choisie && !numero
              ? 'Cette fiche Notion est déjà rattachée à une affaire du portail'
              : `Le numéro ${numero} est déjà pris dans le portail`} : <strong>{[doublon.code_affaire, doublon.nom].filter(Boolean).join(' · ')}</strong>.
            {' '}Ouvrez-la plutôt que d’en créer une seconde.
          </p>
          <button type="button" style={{ ...bouton, borderColor: ROUGE, color: ROUGE }} onClick={() => navigate(`/affaires/${doublon.id}`)}>Ouvrir</button>
        </div>
      )}
    </div>
  )
}
