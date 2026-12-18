import { useState, useContext } from 'react'
import { Camera, Images, Pencil, Plus } from 'lucide-react'
import { useCr } from './CrContexte'
import { PanneauRemarque } from './PanneauxVisite'
import { usePhotosRemarque, PhotosContexte } from './usePhotosRemarque'
import { PhotosDeRemarque } from './PhotosRemarque'
import { libelleZone, miseEnForme, COULEUR_SURLIGNE } from './crLogique'
import { entreesVieChantier, assurerSectionVieChantier } from './vieChantierLogique'

// ─── Vie du chantier (migration 098) ─────────────────────────────────────────
//
// Partie du compte rendu commune au mode Visite et à l'éditeur de bureau :
// les photos et quelques mots sur l'avancement général, entrée par entrée,
// sans destinataire. Placée avant les remarques, comme dans le PDF.

// Bleu de l'avancement, distinct de l'orange des remarques et du vert « Nouvelle »
const COULEUR = '#1B3A5C'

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
        <span style={{ display: 'inline-block', marginBottom: 6, fontSize: 12, fontWeight: 500, color: COULEUR, background: 'rgba(27,58,92,0.10)', borderRadius: 3, padding: '2px 8px' }}>{zone}</span>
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
 * @param sections   toutes les sections du CR (la partie est créée à la première entrée)
 * @param grand      tailles du mode Visite (doigt) ; sinon celles du bureau
 */
export function PartieVieChantier({ sections, cr, zones = [], ops, lectureSeule, grand = false }) {
  const acces = useCr()
  const { ajouterPhotos } = useContext(PhotosContexte)
  const [panneau, setPanneau] = useState(null) // { entree } | {}
  const section = sections.find(s => s.type_section === 'vie_chantier') ?? null
  const entrees = entreesVieChantier(section)
  // Un intervenant extérieur la lit sans y écrire : il ne crée pas de section
  const modifiable = !lectureSeule && !acces.contributeur
  // Sans la migration 098, la base refuserait la section : rien à proposer
  if (!section && !acces.vieChantier) return null
  if (!modifiable && entrees.length === 0) return null

  const enregistrer = async (payload, { compressions }) => {
    if (panneau.entree) {
      await ops.updateRemarque(panneau.entree.id, payload)
      return
    }
    const sectionId = await assurerSectionVieChantier(ops, sections)
    const id = await ops.addSectionRemarque(sectionId, payload)
    if (compressions.length > 0) await ajouterPhotos(id, compressions).catch(() => {})
  }

  return (
    <section aria-label="Vie du chantier" id={section ? `cr-section-${section.id}` : undefined} style={{ marginBottom: grand ? 0 : 14 }}>
      <h2 style={{
        display: 'flex', alignItems: 'center', gap: 8, margin: 0, padding: grand ? '10px 0 8px' : '0 0 8px',
        fontSize: 13, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#5E5854',
      }}>
        <span style={{ flex: 1 }}>
          {entrees.length > 0 && <span style={{ color: '#E8602C' }}>{section.numero_romain} — </span>}
          Vie du chantier
          <span style={{ fontWeight: 400, color: '#9C9591', textTransform: 'none', letterSpacing: 0 }}>
            {entrees.length > 0 ? ` · ${entrees.length}` : ' · photos et avancement de cette visite'}
          </span>
        </span>
        {modifiable && (
          <button type="button" onClick={() => setPanneau({})} style={{ ...bouton(grand, 'white', COULEUR), textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>
            <Plus size={grand ? 18 : 13} /> Ajouter
          </button>
        )}
      </h2>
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
