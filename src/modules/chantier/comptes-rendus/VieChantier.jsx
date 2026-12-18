import { useState, useContext } from 'react'
import { Camera, Images, Pencil, Plus } from 'lucide-react'
import { useCr } from './CrContexte'
import { PanneauRemarque } from './PanneauxVisite'
import { usePhotosRemarque, PhotosContexte } from './usePhotosRemarque'
import { PhotosDeRemarque } from './PhotosRemarque'
import { libelleZone, miseEnForme, COULEUR_SURLIGNE } from './crLogique'
import { entreesVieChantier, sectionVieChantier, assurerSectionVieChantier } from './vieChantierLogique'

// ─── Vie du chantier (migration 098) ─────────────────────────────────────────
//
// Page commune au tableau de bord de la visite et au mode Visite : les photos
// et quelques mots sur l'avancement général, entrée par entrée, sans
// destinataire. Imprimée avant les remarques.

// Couleur de la tuile (VUES de CrDetail), distincte de celles des autres vues
export const COULEUR_VIE_CHANTIER = '#2E6E9E'
const COULEUR = COULEUR_VIE_CHANTIER

const bouton = (grand, fond = 'white', couleur = '#1F1B17') => ({
  minHeight: grand ? 44 : 30, padding: grand ? '0 14px' : '0 10px', borderRadius: 3, fontSize: grand ? 14 : 12, cursor: 'pointer',
  border: fond === 'white' ? '1px solid rgba(0,0,0,0.15)' : 'none', background: fond, color: couleur,
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, whiteSpace: 'nowrap',
})

function CarteEntree({ entree, zones, lectureSeule, grand, onModifier }) {
  const photos = usePhotosRemarque(entree)
  const zone = libelleZone(entree, zones)
  const forme = miseEnForme(entree)
  return (
    <article id={`cr-remarque-${entree.id}`} style={{ background: 'white', padding: grand ? '12px 16px' : '10px 14px', border: '1px solid rgba(0,0,0,0.08)', borderLeft: `4px solid ${COULEUR}` }}>
      {zone && (
        <span style={{ display: 'inline-block', marginBottom: 6, fontSize: 12, fontWeight: 500, color: '#1B3A5C', background: 'rgba(27,58,92,0.10)', borderRadius: 3, padding: '2px 8px' }}>{zone}</span>
      )}
      {entree.description && (
        <p style={{
          margin: 0, fontSize: grand ? 16 : 13, lineHeight: 1.45, color: '#1F1B17', whiteSpace: 'pre-wrap',
          fontWeight: forme.gras ? 700 : 400, fontStyle: forme.italique ? 'italic' : 'normal',
          background: forme.surligne ? COULEUR_SURLIGNE : 'transparent',
        }}>{entree.description}</p>
      )}
      <PhotosDeRemarque ctl={photos} mosaique />
      {!lectureSeule && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, justifyContent: 'flex-end' }}>
          <label style={bouton(grand)} title="Prendre une photo">
            <Camera size={grand ? 17 : 13} /> Photo
            <input type="file" accept="image/*" capture="environment" hidden
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; photos.annoterNouvelle(f) }} />
          </label>
          <label style={bouton(grand)} title="Ajouter des photos de la galerie">
            <Images size={grand ? 17 : 13} /> Galerie
            <input type="file" accept="image/*" multiple hidden
              onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; photos.envoyerFichiers(f) }} />
          </label>
          <button type="button" onClick={onModifier} aria-label="Modifier l’entrée" style={{ ...bouton(grand), padding: grand ? '0 12px' : '0 8px' }}>
            <Pencil size={grand ? 17 : 13} />
          </button>
        </div>
      )}
    </article>
  )
}

/**
 * Page de la Vie du chantier : tuile du tableau de bord de la visite (bureau)
 * et bouton de la barre du mode Visite, comme Présences et Avancement — à la
 * demande de l'agence, pour l'atteindre sans passer par les remarques.
 *
 * @param sections   toutes les sections du CR (la partie est créée à la première entrée)
 * @param grand      tailles du mode Visite (doigt) ; sinon celles du bureau
 * @param onSaisie   prévenu quand la fenêtre de saisie s'ouvre ou se ferme
 *                   (le panneau du mode Visite ne doit pas se fermer avec elle)
 */
export function VueVieChantier({ sections, cr, zones = [], ops, lectureSeule, grand = false, onSaisie = null }) {
  const acces = useCr()
  const { ajouterPhotos, photos: toutesPhotos } = useContext(PhotosContexte)
  const [panneau, setPanneauBrut] = useState(null) // { entree } | {}
  const setPanneau = (p) => { setPanneauBrut(p); onSaisie?.(!!p) }
  const section = sectionVieChantier(sections)
  const entrees = entreesVieChantier(section)
  const nbPhotos = toutesPhotos.filter(p => entrees.some(e => e.id === p.remarque_id)).length
  // Un intervenant extérieur la lit sans y écrire : il ne crée pas de section
  const modifiable = !lectureSeule && !acces.contributeur
  // Sans la migration 098, la base refuserait la section
  const disponible = !!section || acces.vieChantier

  const enregistrer = async (payload, { compressions }) => {
    if (panneau.entree) {
      await ops.updateRemarque(panneau.entree.id, payload)
      return
    }
    const sectionId = await assurerSectionVieChantier(ops, sections)
    const id = await ops.addSectionRemarque(sectionId, payload)
    if (compressions.length > 0) await ajouterPhotos(id, compressions).catch(() => {})
  }

  if (!disponible) {
    return <p style={{ fontSize: grand ? 15 : 13, color: '#5E5854' }}>La Vie du chantier demande la mise à jour 098 de la base (Supabase → SQL Editor).</p>
  }

  return (
    <section aria-label="Vie du chantier">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <p style={{ flex: 1, minWidth: 200, margin: 0, fontSize: grand ? 14 : 12, color: '#5E5854' }}>
          {entrees.length === 0
            ? 'Photos et quelques mots sur l’avancement général, sans destinataire. Imprimés dans le compte rendu, avant les remarques ; la visite suivante repart à vide.'
            : `${entrees.length} entrée${entrees.length > 1 ? 's' : ''} · ${nbPhotos} photo${nbPhotos > 1 ? 's' : ''} · partie ${section.numero_romain} du compte rendu`}
        </p>
        {modifiable && (
          <button type="button" onClick={() => setPanneau({})} style={{ ...bouton(true, COULEUR, 'white'), fontWeight: 600 }}>
            <Plus size={18} /> Ajouter
          </button>
        )}
      </div>
      {entrees.length === 0 && !modifiable && (
        <p style={{ fontSize: grand ? 15 : 13, color: '#9C9591', padding: '24px 0', textAlign: 'center' }}>Rien pour cette visite.</p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: grand ? 10 : 8 }}>
        {entrees.map(e => (
          <CarteEntree key={e.id} entree={e} zones={zones} lectureSeule={!modifiable} grand={grand} onModifier={() => setPanneau({ entree: e })} />
        ))}
      </div>

      {panneau && (
        <PanneauRemarque
          vieChantier
          remarque={panneau.entree ?? null}
          cr={cr} lots={[]} interlocuteurs={[]} zones={zones}
          onEnregistrer={enregistrer}
          onSupprimer={panneau.entree ? (e) => ops.deleteRemarque(e.id) : null}
          onFermer={() => setPanneau(null)}
          signalerErreur={acces.signalerErreur}
        />
      )}
    </section>
  )
}
