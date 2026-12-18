import { useState, useEffect, useRef } from 'react'
import { X, ImagePlus, Plus, Trash2 } from 'lucide-react'
import { CollaborateursSection } from '../shared/components/CollaborateursSection'
import { PHASES_AFFAIRE } from '../affaire/phaseAffaire'
import { InterlocuteursEditeur } from '../modules/chantier/comptes-rendus/InterlocuteursModal'
import { supabase } from '../core/supabase/client'
import { useAuth } from '../core/auth/useAuth'
import { compressImage, COVER_OPTIONS, TAILLE_MAX_OCTETS } from '../shared/utils/compressImage'
import { htDe, ttcDe, tvaAffaire, formatEuros } from '../shared/montants'
import { lignesCadastre, ligneVide, colonnesCadastre, superficieTotale } from '../affaire/cadastreLogique'
import { useAffairesNotion, lireAffairesNotion } from '../shared/notion/affairesNotion'
import { correspondanceCreation, fichesDisponibles, valeursDepuisNotion, memePage } from '../shared/notion/affairesNotionLogique'
import { RattachementNotion } from './RattachementNotion'

// ─── Valeurs par défaut ────────────────────────────────────────────────────
const DEFAULTS = {
  code_affaire: '', nom: '', phase: 'esq', avancement: 0,
  moa_nom: '', moa_adresse: '', moa_telephone: '', moa_telephone_portable: '', moa_email: '',
  projet_adresse: '', projet_commune: '', projet_code_postal: '',
  // Une ligne par section cadastrale ; enregistrées par `colonnesCadastre`
  cadastre_lignes: [ligneVide()],
  terrain_statut: null,
  viab_voirie: false, viab_electricite: false, viab_gaz: false,
  viab_assainissement: false, viab_eaux_pluviales: false, viab_courants_faibles: false,
  doc_cadastre: false, doc_geometre: false, doc_etude_sol: false, doc_servitudes: false,
  // Saisis en HT : c'est le HT qui prime à l'agence ; le TTC se calcule
  enveloppe_ht: '', montant_travaux_ht: '', honoraires_ht: '',
  surface_plancher: '', surface_habitable: '', surface_terrain: '', cos_autorise: '',
  taux_tva: 1.20,
  seuil_aleas_pct: 5.00,
  date_esq: '', date_avp: '', date_pro: '', date_dce: '',
  date_depot_pc: '', date_obtention_pc: '', date_demarrage_travaux: '', date_livraison: '',
  programme_imperatifs: '', programme_interdits: '', programme_prestations: '', notes: '',
}

const TVA_PRESETS = [
  { value: '1.20',  label: '20 %',  sub: 'Neuf / Tertiaire' },
  { value: '1.10',  label: '10 %',  sub: 'Réhab. résidentiel' },
  { value: '1.055', label: '5,5 %', sub: 'Réhab. logement social' },
  { value: 'autre', label: 'Autre', sub: 'Saisie libre' },
]

function detectTvaPreset(taux) {
  const t = parseFloat(taux) || 1.20
  if (Math.abs(t - 1.20) < 0.001) return '1.20'
  if (Math.abs(t - 1.10) < 0.001) return '1.10'
  if (Math.abs(t - 1.055) < 0.001) return '1.055'
  return 'autre'
}

const NUMERIC_FIELDS = [
  'enveloppe_ht', 'montant_travaux_ht', 'honoraires_ht',
  'surface_plancher', 'surface_habitable', 'surface_terrain', 'cos_autorise',
]
const DATE_FIELDS = [
  'date_esq', 'date_avp', 'date_pro', 'date_dce',
  'date_depot_pc', 'date_obtention_pc', 'date_demarrage_travaux', 'date_livraison',
]

// Montant HT → son pendant TTC enregistré à côté
const TTC_DE = { enveloppe_ht: 'enveloppe_ttc', montant_travaux_ht: 'montant_travaux_ttc', honoraires_ht: 'honoraires_ttc' }

function initialForm(affaire) {
  if (!affaire) return { ...DEFAULTS }
  return Object.fromEntries(
    Object.keys(DEFAULTS).map(k => {
      if (k === 'cadastre_lignes') return [k, lignesCadastre(affaire)]
      // Une affaire d'avant la migration 064 n'a que le TTC : son HT s'en déduit
      if (TTC_DE[k]) return [k, htDe(affaire[k], affaire[TTC_DE[k]], tvaAffaire(affaire)) ?? '']
      const v = affaire[k]
      if (v === undefined) return [k, DEFAULTS[k]]
      // terrain_statut: keep null as-is (valid DB value)
      if (k === 'terrain_statut') return [k, v ?? null]
      if (v === null) return [k, DEFAULTS[k]]
      // Date fields: keep ISO string prefix only
      if (DATE_FIELDS.includes(k) && typeof v === 'string') return [k, v.slice(0, 10)]
      return [k, v]
    })
  )
}

/** Le TTC enregistré à côté de chaque montant HT saisi. */
function avecTTC(donnees) {
  const tva = tvaAffaire(donnees)
  const resultat = { ...donnees }
  for (const [ht, ttc] of Object.entries(TTC_DE)) resultat[ttc] = ttcDe(donnees[ht], tva)
  return resultat
}

function cleanData(form) {
  const { cadastre_lignes: lignes, ...reste } = form
  return Object.fromEntries(
    Object.entries({ ...reste, ...colonnesCadastre(lignes) }).map(([k, v]) => {
      if ((NUMERIC_FIELDS.includes(k) || DATE_FIELDS.includes(k)) && v === '') return [k, null]
      if (NUMERIC_FIELDS.includes(k) && v !== null && v !== '') return [k, parseFloat(v)]
      if (k === 'taux_tva') return [k, parseFloat(v) || 1.20]
      if (k === 'seuil_aleas_pct') return [k, parseFloat(v) || 5.00]
      if (k === 'terrain_statut') return [k, v || null]
      if (k === 'phase') return [k, v || 'esq']
      return [k, v]
    })
  )
}

// ─── Composants de champ ──────────────────────────────────────────────────
// Sous un montant HT, son TTC en petit, au taux de TVA choisi plus bas
function EquivalentTTC({ ht, tva }) {
  const ttc = ttcDe(ht, Number(tva) > 0 ? Number(tva) : 1.2)
  if (ttc == null) return null
  return (
    <p style={{ margin: '4px 0 0', fontSize: 11, color: '#9C9591' }}>
      soit {formatEuros(ttc)} TTC
    </p>
  )
}
function Label({ children }) {
  return (
    <label style={{
      display: 'block',
      fontSize: 11,
      fontWeight: 500,
      color: 'var(--jga-beige)',
      letterSpacing: '0.05em',
      textTransform: 'uppercase',
      marginBottom: 5,
    }}>
      {children}
    </label>
  )
}

const inputBase = {
  width: '100%',
  height: 38,
  padding: '0 10px',
  borderRadius: 2,
  border: '0.5px solid rgba(0,0,0,0.12)',
  backgroundColor: '#FAFAF9',
  fontSize: 13,
  color: '#1F1B17',
  outline: 'none',
  transition: 'border-color 0.15s, box-shadow 0.15s, background-color 0.15s',
}

function TextInput({ value, onChange, placeholder, type = 'text', ...rest }) {
  const [focused, setFocused] = useState(false)
  return (
    <input
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        ...inputBase,
        borderColor: focused ? 'var(--jga-orange)' : 'rgba(0,0,0,0.12)',
        backgroundColor: focused ? 'white' : '#FAFAF9',
        boxShadow: focused ? '0 0 0 3px rgba(232,96,44,0.12)' : 'none',
      }}
      {...rest}
    />
  )
}

function SelectInput({ value, onChange, options }) {
  const [focused, setFocused] = useState(false)
  return (
    <select
      value={value}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        ...inputBase,
        cursor: 'pointer',
        borderColor: focused ? 'var(--jga-orange)' : 'rgba(0,0,0,0.12)',
        backgroundColor: focused ? 'white' : '#FAFAF9',
        boxShadow: focused ? '0 0 0 3px rgba(232,96,44,0.12)' : 'none',
      }}
    >
      {options.map(o => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )
}

function TextArea({ value, onChange, placeholder }) {
  const [focused, setFocused] = useState(false)
  return (
    <textarea
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        width: '100%',
        minHeight: 80,
        padding: '8px 10px',
        borderRadius: 2,
        border: '0.5px solid rgba(0,0,0,0.12)',
        backgroundColor: focused ? 'white' : '#FAFAF9',
        borderColor: focused ? 'var(--jga-orange)' : 'rgba(0,0,0,0.12)',
        boxShadow: focused ? '0 0 0 3px rgba(232,96,44,0.12)' : 'none',
        fontSize: 13,
        color: '#1F1B17',
        outline: 'none',
        resize: 'vertical',
        fontFamily: 'inherit',
        transition: 'border-color 0.15s, box-shadow 0.15s, background-color 0.15s',
      }}
    />
  )
}

// `recherche` : repère de la barre de recherche du bandeau (`?champ=`), qui
// place le curseur dans le champ et le met en évidence
function Field({ label, children, style, recherche }) {
  return (
    <div style={style} data-recherche={recherche}>
      <Label>{label}</Label>
      {children}
    </div>
  )
}

function SectionHeader({ title, recherche }) {
  return (
    <div style={{ marginBottom: 18, marginTop: 4 }} data-recherche={recherche}>
      <p style={{ fontSize: 12, fontWeight: 500, color: 'var(--jga-orange)', marginBottom: 6 }}>
        {title}
      </p>
      <div style={{ height: '0.5px', backgroundColor: 'var(--jga-orange)', opacity: 0.2 }} />
    </div>
  )
}

function CheckRow({ label, checked, onChange }) {
  return (
    <label style={{
      display: 'flex',
      alignItems: 'center',
      gap: 7,
      cursor: 'pointer',
      fontSize: 12,
      color: '#374151',
      userSelect: 'none',
    }}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        style={{ accentColor: 'var(--jga-orange)', width: 14, height: 14, cursor: 'pointer' }}
      />
      {label}
    </label>
  )
}

function RadioRow({ label, value, current, onChange }) {
  return (
    <label style={{
      display: 'flex',
      alignItems: 'center',
      gap: 7,
      cursor: 'pointer',
      fontSize: 12,
      color: '#374151',
      userSelect: 'none',
    }}>
      <input
        type="radio"
        value={value}
        checked={current === value}
        onChange={onChange}
        style={{ accentColor: 'var(--jga-orange)', cursor: 'pointer' }}
      />
      {label}
    </label>
  )
}

const grid2 = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }
// Section, parcelles, superficie, corbeille
const LIGNE_CADASTRE = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr) 38px', gap: 10, alignItems: 'center' }

// ─── Composant principal ───────────────────────────────────────────────────
// `file` est déjà compressé (cf. handlePhotoSelect) : cette fonction ne fait
// plus qu'envoyer et faire le ménage.
async function uploadPhoto(file, affaireId, oldPhotoUrl) {
  const path = `${affaireId}/${Date.now()}.webp`
  const { error } = await supabase.storage
    .from('affaires-photos')
    .upload(path, file, { contentType: file.type || 'image/webp', upsert: true })
  if (error) throw error

  // L'ancienne photo n'est effacée qu'une fois la nouvelle en place : dans
  // l'ordre inverse, un envoi qui échoue laissait l'affaire sans photo du tout.
  if (oldPhotoUrl) {
    try {
      const parts = oldPhotoUrl.split('/affaires-photos/')
      if (parts.length > 1) {
        await supabase.storage.from('affaires-photos').remove([parts[1].split('?')[0]])
      }
    } catch (e) {
      console.warn('Suppression ancienne photo:', e)
    }
  }

  const { data } = supabase.storage.from('affaires-photos').getPublicUrl(path)
  return data.publicUrl
}

// `affairesExistantes` : toutes les affaires du portail (doublons) ;
// `notionInitial` : fiche Notion à reprendre d'office (lien de la gestion d'agence)
export function AffaireFormModal({ affaire = null, onSave, onClose, scrollToSection, open = true, mode: modeProp = undefined, affairesExistantes = [], notionInitial = null }) {
  const mode = modeProp ?? (affaire ? 'edit' : 'create')
  const { user, estAgence } = useAuth()
  // La fiche Notion ne se choisit qu'à la création, par l'agence
  const avecNotion = mode === 'create' && estAgence
  const notion = useAffairesNotion({ actif: avecNotion })
  const [choisieId, setChoisieId] = useState(null)
  const [form, setForm] = useState(() => initialForm(affaire))
  const [tvaPreset, setTvaPreset] = useState(() => detectTvaPreset(affaire?.taux_tva))
  const [saving, setSaving] = useState(false)
  const [codeError, setCodeError] = useState('')
  const [formError, setFormError] = useState(null)
  const [isAssigned, setIsAssigned] = useState(true)
  const formRef = useRef(null)
  const photoInputRef = useRef(null)
  const [photoPreview, setPhotoPreview] = useState(affaire?.photo_url ?? null)
  const [photoFile, setPhotoFile] = useState(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState(null)
  const [photoGain, setPhotoGain] = useState(null)

  useEffect(() => {
    if (!affaire?.id || !user?.id) return
    supabase
      .from('affaire_collaborateurs')
      .select('id')
      .eq('affaire_id', affaire.id)
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => setIsAssigned(!!data))
  }, [affaire?.id, user?.id])

  useEffect(() => {
    if (!open) return
    if (mode === 'create' || !affaire) {
      setForm({ ...DEFAULTS })
      setTvaPreset('1.20')
      setCodeError('')
      setPhotoPreview(null)
      setPhotoFile(null)
    } else {
      const f = { ...affaire }
      DATE_FIELDS.forEach(k => { if (typeof f[k] === 'string') f[k] = f[k].slice(0, 10) })
      setForm({
        ...f,
        moa_telephone_portable: affaire.moa_telephone_portable ?? '',
        cadastre_lignes: lignesCadastre(affaire),
        terrain_statut: affaire.terrain_statut ?? null,
        taux_tva: affaire.taux_tva ?? 1.20,
        seuil_aleas_pct: affaire.seuil_aleas_pct ?? 5.00,
      })
      setTvaPreset(detectTvaPreset(affaire.taux_tva))
      setCodeError('')
      setPhotoPreview(affaire.photo_url ?? null)
      setPhotoFile(null)
    }
  }, [open, mode, affaire])

  useEffect(() => {
    if (open) setFormError(null)
  }, [open])

  useEffect(() => {
    if (!scrollToSection) return
    const timer = setTimeout(() => {
      const el = formRef.current?.querySelector(`[data-section="${scrollToSection}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => clearTimeout(timer)
  }, [scrollToSection])

  // Fermeture sur Escape
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const fichesLues = notion.etat === 'ok' ? notion.fiches : null
  const choisie = fichesLues?.find((f) => f.id === choisieId) ?? null
  const correspondance = correspondanceCreation({ code: form.code_affaire, choisie, fiches: fichesLues, affaires: affairesExistantes })
  // Une lecture incomplète de Notion ne décide d'aucune création de fiche
  const creerFiche = avecNotion && correspondance.creerFiche && notion.complete && !correspondance.doublon
  const disponibles = (fichesLues ? fichesDisponibles(fichesLues, affairesExistantes) : [])
    .map((f) => ({ id: f.id, code_affaire: f.reference, nom: f.moa ?? '', moa_nom: '' }))

  const reprendreFiche = (fiche) => {
    // La page reste à part (choisieId) : un code retapé ne la perd pas
    const valeurs = valeursDepuisNotion(fiche)
    delete valeurs.notion_page_id
    setChoisieId(fiche.id)
    setForm((f) => ({ ...f, ...valeurs }))
    setCodeError('')
  }
  const choisirFiche = (id) => {
    const fiche = fichesLues?.find((f) => f.id === id)
    if (fiche) reprendreFiche(fiche)
  }

  // Ouverte depuis la liste des affaires de la gestion d'agence : la fiche est
  // reprise (même lecture, gardée en mémoire, que celle du bloc Notion)
  useEffect(() => {
    if (!notionInitial || !avecNotion) return
    let actif = true
    lireAffairesNotion()
      .then(({ fiches }) => {
        const fiche = fiches.find((f) => memePage(f.id, notionInitial))
        if (actif && fiche) reprendreFiche(fiche)
      })
      .catch(() => {})
    return () => { actif = false }
  }, [notionInitial, avecNotion])

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const setNum = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))
  const toggle = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.checked }))
  const setLigneCadastre = (i, champ) => (e) => setForm(f => ({
    ...f, cadastre_lignes: f.cadastre_lignes.map((l, j) => (j === i ? { ...l, [champ]: e.target.value } : l)),
  }))
  const ajouterLigneCadastre = () => setForm(f => ({ ...f, cadastre_lignes: [...f.cadastre_lignes, ligneVide()] }))
  const retirerLigneCadastre = (i) => setForm(f => {
    const reste = f.cadastre_lignes.filter((_, j) => j !== i)
    return { ...f, cadastre_lignes: reste.length ? reste : [ligneVide()] }
  })
  const totalCadastre = superficieTotale(form.cadastre_lignes ?? [])

  // La compression a lieu ici, à la sélection, et non à l'enregistrement : un
  // fichier illisible est signalé tout de suite, et la soumission du formulaire
  // n'a plus qu'un envoi léger à faire.
  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setPhotoError(null)
    setPhotoGain(null)

    // `accept` n'est qu'une suggestion : un glisser-déposer ou un sélecteur
    // réglé sur « tous les fichiers » passe outre.
    if (!file.type.startsWith('image/')) {
      setPhotoError('Ce fichier n’est pas une image.')
      return
    }
    if (file.size > TAILLE_MAX_OCTETS) {
      setPhotoError(`Fichier trop volumineux (${Math.round(file.size / 1024 / 1024)} Mo, maximum ${Math.round(TAILLE_MAX_OCTETS / 1024 / 1024)} Mo).`)
      return
    }

    // Aperçu tout de suite, sur le fichier d'origine : la compression peut
    // prendre un instant sur une grande photo.
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview)
    setPhotoPreview(URL.createObjectURL(file))
    setPhotoBusy(true)

    try {
      const compressed = await compressImage(file, COVER_OPTIONS)
      setPhotoFile(compressed)
      setPhotoGain({ avant: file.size, apres: compressed.size })
    } catch (err) {
      setPhotoFile(null)
      if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview)
      setPhotoPreview(affaire?.photo_url ?? null)
      setPhotoError(err.message ?? 'Impossible de traiter cette image.')
    } finally {
      setPhotoBusy(false)
    }
  }

  const handlePhotoRemove = () => {
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview)
    setPhotoFile(null)
    setPhotoPreview(null)
    setPhotoError(null)
    setPhotoGain(null)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!/^\d{4}-[A-Z]{3}$/.test(form.code_affaire)) {
      setCodeError('Format attendu : 4 chiffres, tiret, 3 lettres majuscules (ex. 2024-ABC)')
      return
    }
    if (mode === 'create' && correspondance.doublon) {
      setCodeError(`Le numéro ${correspondance.numero ?? ''} est déjà pris dans le portail : ${correspondance.doublon.code_affaire}. Pas de doublon.`)
      return
    }
    setCodeError('')
    setFormError(null)
    setSaving(true)
    try {
      let finalPhotoUrl = photoPreview
      if (photoFile) {
        const folderId = affaire?.id ?? crypto.randomUUID()
        const oldPhotoUrl = affaire?.photo_url ?? null
        finalPhotoUrl = await uploadPhoto(photoFile, folderId, oldPhotoUrl)
      }
      const donnees = { ...avecTTC(cleanData(form)), photo_url: finalPhotoUrl ?? null }
      // Rattachée à sa fiche Notion : choisie, ou du même numéro
      if (avecNotion && correspondance.fiche) donnees.notion_page_id = correspondance.fiche.id
      await onSave(donnees, { creerFiche })
      onClose()
    } catch (err) {
      if (err.message?.includes('affaires_code_affaire_key')) {
        setFormError('Ce code affaire existe déjà. Choisissez un code différent.')
      } else {
        setFormError("Erreur lors de l'enregistrement : " + err.message)
      }
    } finally {
      setSaving(false)
    }
  }

  const isEdit = Boolean(affaire?.id)

  return (
    // Pas de fermeture au clic à côté : la fiche se refermait en perdant les
    // modifications. On la quitte par la croix ou « Annuler ».
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0,0,0,0.3)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        padding: '24px 16px',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 720,
          backgroundColor: 'white',
          borderRadius: 0,
          border: '0.5px solid rgba(0,0,0,0.08)',
          display: 'flex',
          flexDirection: 'column',
          maxHeight: 'calc(100vh - 48px)',
          overflow: 'hidden',
        }}
      >
        {/* Modal header */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '22px 32px 18px',
          borderBottom: '0.5px solid rgba(0,0,0,0.08)',
          flexShrink: 0,
        }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 500, color: '#1F1B17' }}>
              {isEdit ? "Modifier l'affaire" : 'Nouvelle affaire'}
            </h2>
            {isEdit && (
              <p style={{ fontSize: 11, color: 'var(--jga-beige)', marginTop: 2 }}>
                {affaire.code_affaire} · {affaire.nom}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 30, height: 30, borderRadius: 2,
              border: 'none', backgroundColor: 'transparent',
              cursor: 'pointer', color: 'var(--jga-beige)',
            }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#FAF7F2'}
            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
          >
            <X size={16} />
          </button>
        </div>

        {/* Form body */}
        <form
          ref={formRef}
          id="affaire-form"
          onSubmit={handleSubmit}
          style={{ flex: 1, overflowY: 'auto', padding: '28px 32px' }}
        >
          {avecNotion && (
            <RattachementNotion
              notion={notion}
              disponibles={disponibles}
              choisie={choisie}
              correspondance={correspondance}
              code={form.code_affaire}
              onChoisir={choisirFiche}
              onDetacher={() => setChoisieId(null)}
            />
          )}
          {/* ── Photo de couverture ── */}
          <div style={{ marginBottom: 28 }} data-recherche="photo">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoSelect}
              style={{ display: 'none' }}
            />
            {photoPreview ? (
              <div style={{ position: 'relative', height: 160, borderRadius: 2, overflow: 'hidden', cursor: 'pointer' }}
                onClick={() => photoInputRef.current?.click()}
              >
                <img
                  src={photoPreview}
                  alt="Couverture"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                {photoBusy && (
                  <div style={{
                    position: 'absolute', inset: 0, backgroundColor: 'rgba(255,255,255,0.85)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    justifyContent: 'center', gap: 10, zIndex: 1,
                  }}>
                    <div style={{
                      width: 24, height: 24, borderRadius: '50%',
                      border: '2px solid #E9E2D6', borderTopColor: 'var(--jga-orange)',
                      animation: 'jga-spin 0.8s linear infinite',
                    }} />
                    <span style={{ fontSize: 12, color: '#5E5854' }}>Compression en cours…</span>
                  </div>
                )}
                <div style={{
                  position: 'absolute', inset: 0,
                  backgroundColor: 'rgba(0,0,0,0)', transition: 'background-color 0.15s',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
                }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(0,0,0,0.35)'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = 'rgba(0,0,0,0)'}
                  onClick={e => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    style={{
                      padding: '6px 14px', borderRadius: 3, fontSize: 12, fontWeight: 500,
                      border: 'none', backgroundColor: 'white', color: '#1F1B17', cursor: 'pointer',
                      opacity: 0, transition: 'opacity 0.15s',
                    }}
                    onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                    onMouseLeave={e => e.currentTarget.style.opacity = '0'}
                  >
                    Changer
                  </button>
                  <button
                    type="button"
                    onClick={handlePhotoRemove}
                    style={{
                      width: 30, height: 30, borderRadius: '50%', border: 'none',
                      backgroundColor: 'rgba(255,255,255,0.9)', color: '#B8412C',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', opacity: 0, transition: 'opacity 0.15s',
                    }}
                    onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                    onMouseLeave={e => e.currentTarget.style.opacity = '0'}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                style={{
                  width: '100%', height: 160, borderRadius: 2,
                  border: '1.5px dashed rgba(0,0,0,0.15)', backgroundColor: '#FAFAF9',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 8, cursor: 'pointer', color: '#9C9591', transition: 'border-color 0.15s, background-color 0.15s',
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--jga-orange)'; e.currentTarget.style.backgroundColor = 'rgba(232,96,44,0.10)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor = 'rgba(0,0,0,0.15)'; e.currentTarget.style.backgroundColor = '#FAFAF9' }}
              >
                <ImagePlus size={24} style={{ opacity: 0.5 }} />
                <span style={{ fontSize: 13, fontWeight: 500 }}>Ajouter une photo de couverture</span>
                <span style={{ fontSize: 11 }}>
                  JPG, PNG, WEBP — redimensionnée automatiquement
                </span>
              </button>
            )}

            {photoError && (
              <p style={{ fontSize: 11, color: '#B8412C', marginTop: 6 }}>{photoError}</p>
            )}
            {!photoError && photoGain && (
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6 }}>
                Compressée : {Math.round(photoGain.avant / 1024)} Ko → {Math.round(photoGain.apres / 1024)} Ko
                {photoGain.avant > 0 && ` (−${Math.round((1 - photoGain.apres / photoGain.avant) * 100)} %)`}
              </p>
            )}
          </div>

          {/* ── Section 1 : Identification ── */}
          <SectionHeader title="Identification" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 28 }}>
            <div style={grid2}>
              <Field label="Code affaire *" recherche="code">
                <TextInput
                  value={form.code_affaire}
                  onChange={e => {
                    setCodeError('')
                    set('code_affaire')(e)
                  }}
                  placeholder="2024-ABC"
                />
                {codeError
                  ? <p style={{ fontSize: 12, color: '#E24B4A', marginTop: 4 }}>{codeError}</p>
                  : <p style={{ fontSize: 11, color: 'var(--jga-beige)', marginTop: 4 }}>4 chiffres, tiret, 3 lettres majuscules</p>
                }
                {formError && (
                  <p style={{ fontSize: 11, color: '#B8412C', marginTop: 4 }}>{formError}</p>
                )}
              </Field>
              <Field label="Nom de l'affaire *" recherche="nom">
                <TextInput value={form.nom} onChange={set('nom')} placeholder="Résidence Les Peupliers" required />
              </Field>
            </div>
            <Field label="Phase" style={{ maxWidth: 240 }} recherche="phase">
              <SelectInput
                value={form.phase}
                onChange={set('phase')}
                options={PHASES_AFFAIRE}
              />
            </Field>
          </div>

          {/* ── Section 2 : Maître d'ouvrage ── */}
          <SectionHeader title="Maître d'ouvrage" recherche="moa" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 28 }}>
            <div style={grid2}>
              <Field label="Nom / Raison sociale">
                <TextInput value={form.moa_nom} onChange={set('moa_nom')} placeholder="Ville de Lyon" />
              </Field>
              <Field label="Email">
                <TextInput type="email" value={form.moa_email} onChange={set('moa_email')} placeholder="contact@mairie.fr" />
              </Field>
            </div>
            <div style={grid2}>
              <Field label="Téléphone fixe">
                <TextInput type="tel" value={form.moa_telephone} onChange={set('moa_telephone')} placeholder="04 00 00 00 00" />
              </Field>
              <Field label="Téléphone portable">
                <TextInput type="tel" value={form.moa_telephone_portable} onChange={set('moa_telephone_portable')} placeholder="06 00 00 00 00" />
              </Field>
            </div>
            <Field label="Adresse">
              <TextInput value={form.moa_adresse} onChange={set('moa_adresse')} placeholder="1 place de la Mairie" />
            </Field>
          </div>

          {/* ── Interlocuteurs : les mêmes que dans les visites de chantier ── */}
          <div data-section="interlocuteurs">
            <SectionHeader title="Interlocuteurs" recherche="interlocuteurs" />
            <div style={{ marginBottom: 28 }}>
              {isEdit ? (
                <>
                  <p style={{ fontSize: 11, color: '#9C9591', margin: '0 0 12px' }}>
                    Enregistrés aussitôt, et repris dans les comptes rendus de chantier.
                  </p>
                  <InterlocuteursEditeur affaireId={affaire.id} />
                </>
              ) : (
                <p style={{ fontSize: 12, color: '#9C9591', margin: 0 }}>
                  Créez d'abord l'affaire : ses interlocuteurs s'ajoutent ensuite, depuis cette fiche.
                </p>
              )}
            </div>
          </div>

          {/* ── Section 3 : Site du projet ── */}
          <SectionHeader title="Site du projet" recherche="site" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 28 }}>
            <Field label="Adresse du terrain">
              <TextInput value={form.projet_adresse} onChange={set('projet_adresse')} placeholder="12 rue des Peupliers" />
            </Field>
            <div style={grid2}>
              <Field label="Commune">
                <TextInput value={form.projet_commune} onChange={set('projet_commune')} placeholder="Calais" />
              </Field>
              <Field label="Code postal">
                <TextInput value={form.projet_code_postal} onChange={set('projet_code_postal')} placeholder="62100" />
              </Field>
            </div>
            <div>
              <div style={{ ...LIGNE_CADASTRE, marginBottom: 5 }} data-recherche="cadastre">
                <Label>Section cadastrale</Label>
                <Label>Numéro(s) de parcelle(s)</Label>
                <Label>Superficie (m²)</Label>
                <span />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(form.cadastre_lignes ?? []).map((ligne, i) => (
                  <div key={i} style={LIGNE_CADASTRE}>
                    <TextInput value={ligne.section} onChange={setLigneCadastre(i, 'section')} placeholder="AB"
                      aria-label={`Section cadastrale ${i + 1}`} />
                    <TextInput value={ligne.parcelles} onChange={setLigneCadastre(i, 'parcelles')} placeholder="0142, 0143"
                      aria-label={`Parcelles de la section ${i + 1}`} />
                    <TextInput type="number" step="0.01" value={ligne.superficie} onChange={setLigneCadastre(i, 'superficie')} placeholder="4200"
                      aria-label={`Superficie de la section ${i + 1}`} />
                    <button type="button" onClick={() => retirerLigneCadastre(i)} title="Retirer cette section"
                      aria-label={`Retirer la section ${i + 1}`}
                      style={{
                        width: 38, height: 38, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        border: 'none', background: 'none', cursor: 'pointer', color: '#9C9591', padding: 0,
                      }}>
                      <Trash2 size={14} strokeWidth={1.5} />
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={ajouterLigneCadastre}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 32,
                    background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                    fontSize: 12, color: 'var(--jga-orange)',
                  }}>
                  <Plus size={13} strokeWidth={1.5} /> Ajouter une section
                </button>
                {(form.cadastre_lignes ?? []).length > 1 && totalCadastre != null && (
                  <span style={{ fontSize: 11, color: '#9C9591' }}>
                    Superficie totale : {totalCadastre.toLocaleString('fr-FR')} m²
                  </span>
                )}
              </div>
            </div>

            <Field label="Statut du terrain" recherche="terrain">
              <div style={{ display: 'flex', gap: 20, marginTop: 4 }}>
                {[
                  { value: 'propriete', label: 'Pleine propriété' },
                  { value: 'compromis', label: 'Compromis en cours' },
                  { value: 'location', label: 'Location' },
                  { value: 'en_vue', label: 'En vue' },
                ].map(r => (
                  <RadioRow
                    key={r.value}
                    label={r.label}
                    value={r.value}
                    current={form.terrain_statut}
                    onChange={set('terrain_statut')}
                  />
                ))}
              </div>
            </Field>

            <Field label="Viabilités existantes" recherche="viabilites">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 4 }}>
                {[
                  { key: 'viab_voirie', label: 'Voirie' },
                  { key: 'viab_electricite', label: 'Électricité' },
                  { key: 'viab_gaz', label: 'Gaz' },
                  { key: 'viab_assainissement', label: 'Assainissement' },
                  { key: 'viab_eaux_pluviales', label: 'Eaux pluviales' },
                  { key: 'viab_courants_faibles', label: 'Courants faibles' },
                ].map(v => (
                  <CheckRow key={v.key} label={v.label} checked={form[v.key]} onChange={toggle(v.key)} />
                ))}
              </div>
            </Field>
          </div>

          {/* ── Section 4 : Documents ── */}
          <SectionHeader title="Documents disponibles" recherche="documents" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 28 }}>
            {[
              { key: 'doc_cadastre', label: 'Copie du cadastre' },
              { key: 'doc_geometre', label: 'Relevé de géomètre' },
              { key: 'doc_etude_sol', label: 'Étude de sol' },
              { key: 'doc_servitudes', label: 'Servitudes' },
            ].map(d => (
              <CheckRow key={d.key} label={d.label} checked={form[d.key]} onChange={toggle(d.key)} />
            ))}
          </div>

          {/* ── Section 5 : Financier ── */}
          <div data-section="financier">
            <SectionHeader title="Financier" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 28 }}>
            <div style={grid2}>
              <Field label="Enveloppe globale initiale HT (€)" recherche="enveloppe">
                <TextInput type="number" step="0.01" value={form.enveloppe_ht} onChange={setNum('enveloppe_ht')} placeholder="1 000 000" />
                <EquivalentTTC ht={form.enveloppe_ht} tva={form.taux_tva} />
              </Field>
              <Field label="dont Travaux HT (€)" recherche="travaux">
                <TextInput type="number" step="0.01" value={form.montant_travaux_ht} onChange={setNum('montant_travaux_ht')} placeholder="800 000" />
                <EquivalentTTC ht={form.montant_travaux_ht} tva={form.taux_tva} />
              </Field>
            </div>
            <div style={grid2}>
              <Field label="dont Honoraires architecte HT (€)" recherche="honoraires">
                <TextInput type="number" step="0.01" value={form.honoraires_ht} onChange={setNum('honoraires_ht')} placeholder="70 000" />
                <EquivalentTTC ht={form.honoraires_ht} tva={form.taux_tva} />
              </Field>
              <Field label="Surface de plancher (m²)" recherche="surfaces">
                <TextInput type="number" value={form.surface_plancher} onChange={setNum('surface_plancher')} placeholder="1 800" />
              </Field>
            </div>
            <div style={grid2}>
              <Field label="SHAB — Surface habitable (m²)">
                <TextInput type="number" value={form.surface_habitable} onChange={setNum('surface_habitable')} placeholder="1 650" />
              </Field>
              <Field label="Surface terrain (m²)">
                <TextInput type="number" value={form.surface_terrain} onChange={setNum('surface_terrain')} placeholder="4 200" />
              </Field>
            </div>

            {/* Taux de TVA */}
            <Field label="Taux de TVA applicable" recherche="tva">
              <div style={{ display: 'flex', gap: 6 }}>
                {TVA_PRESETS.map(p => {
                  const sel = tvaPreset === p.value
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => {
                        setTvaPreset(p.value)
                        if (p.value !== 'autre') setForm(f => ({ ...f, taux_tva: parseFloat(p.value) }))
                      }}
                      style={{
                        flex: 1, padding: '8px 12px', borderRadius: 2, cursor: 'pointer',
                        backgroundColor: sel ? 'rgba(232,96,44,0.10)' : '#FAFAF9',
                        border: sel ? '1.5px solid #E8602C' : '0.5px solid rgba(0,0,0,0.12)',
                        textAlign: 'left',
                        transition: 'border-color 0.15s, background-color 0.15s',
                      }}
                    >
                      <p style={{ fontSize: 13, fontWeight: 500, color: sel ? '#E8602C' : '#1F1B17', marginBottom: 2 }}>
                        {p.label}
                      </p>
                      <p style={{ fontSize: 10, color: '#9C9591' }}>{p.sub}</p>
                    </button>
                  )
                })}
              </div>
              {tvaPreset === 'autre' && (
                <div style={{ marginTop: 8 }}>
                  <input
                    type="number"
                    min="1.00" max="1.30" step="0.005"
                    value={form.taux_tva}
                    onChange={e => setForm(f => ({ ...f, taux_tva: e.target.value }))}
                    placeholder="Ex: 1.085 pour 8,5%"
                    style={{ ...inputBase, width: 200 }}
                  />
                  {form.taux_tva !== '' && parseFloat(form.taux_tva) > 1 && (
                    <p style={{ fontSize: 11, color: '#9C9591', marginTop: 4 }}>
                      soit {((parseFloat(form.taux_tva) - 1) * 100).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} % de TVA
                    </p>
                  )}
                </div>
              )}
            </Field>

            {/* Seuil d'aléas */}
            <Field label="Seuil d'aléas contractuels" recherche="aleas">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="number"
                  min="0" max="20" step="0.5"
                  value={form.seuil_aleas_pct}
                  onChange={setNum('seuil_aleas_pct')}
                  style={{ ...inputBase, width: 120 }}
                />
                <span style={{ fontSize: 13, color: '#5E5854' }}>%</span>
              </div>
              <p style={{ fontSize: 11, color: '#9C9591', marginTop: 6 }}>
                Pourcentage du marché de base au-delà duquel une alerte est déclenchée dans le suivi financier.
              </p>
            </Field>
          </div>

          {/* ── Section 6 : Calendrier ── */}
          <SectionHeader title="Calendrier des phases" recherche="calendrier" />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 28 }}>
            {[
              { key: 'date_esq', label: 'Esquisse (ESQ)' },
              { key: 'date_avp', label: 'Avant-Projet (AVP)' },
              { key: 'date_pro', label: 'Projet (PRO)' },
              { key: 'date_dce', label: 'DCE' },
              { key: 'date_depot_pc', label: 'Dépôt Permis de Construire' },
              { key: 'date_obtention_pc', label: 'Obtention Permis de Construire' },
              { key: 'date_demarrage_travaux', label: 'Démarrage des travaux' },
              { key: 'date_livraison', label: 'Livraison prévisionnelle' },
            ].map(d => (
              <Field key={d.key} label={d.label}>
                <TextInput type="date" value={form[d.key]} onChange={set(d.key)} />
              </Field>
            ))}
          </div>

          {/* ── Section 7 : Collaborateurs (édition uniquement) ── */}
          {isEdit && (
            <div>
              <SectionHeader title="Équipe" recherche="equipe" />
              <div style={{ marginBottom: 28 }}>
                {!isAssigned && (
                  <button
                    type="button"
                    onClick={async () => {
                      const { error } = await supabase
                        .from('affaire_collaborateurs')
                        .upsert(
                          [{ affaire_id: affaire.id, user_id: user.id, role: 'proprietaire' }],
                          { onConflict: 'affaire_id,user_id' }
                        )
                      if (!error) setIsAssigned(true)
                    }}
                    style={{
                      fontSize: 11, color: 'var(--jga-orange)',
                      background: 'var(--jga-orange-light)',
                      border: '0.5px solid rgba(224,90,30,0.3)',
                      borderRadius: 3, padding: '4px 10px',
                      cursor: 'pointer', marginBottom: 12,
                    }}
                  >
                    + M'assigner comme responsable de cette affaire
                  </button>
                )}
                <CollaborateursSection affaireId={affaire?.id} />
              </div>
            </div>
          )}

          {/* ── Section 8 : Programme & Notes ── */}
          <SectionHeader title="Programme & Notes" recherche="programme" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Field label="Impératifs / Souhaits du maître d'ouvrage">
              <TextArea value={form.programme_imperatifs} onChange={set('programme_imperatifs')} placeholder="Ex. : Ossature bois, BBC, livraison avant été 2026…" />
            </Field>
            <Field label="Éléments non souhaités">
              <TextArea value={form.programme_interdits} onChange={set('programme_interdits')} placeholder="Ex. : Pas de couleur sombre en façade…" />
            </Field>
            <Field label="Niveau de prestations attendu">
              <TextArea value={form.programme_prestations} onChange={set('programme_prestations')} placeholder="Ex. : Prestations haut de gamme, matériaux nobles…" />
            </Field>
            <Field label="Notes internes" recherche="notes">
              <TextArea value={form.notes} onChange={set('notes')} placeholder="Notes réservées à l'équipe JGA…" />
            </Field>
          </div>
        </form>

        {/* Modal footer */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 10,
          padding: '18px 32px 22px',
          borderTop: '0.5px solid rgba(0,0,0,0.08)',
          flexShrink: 0,
        }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '9px 18px',
              borderRadius: 2,
              border: '0.5px solid rgba(0,0,0,0.15)',
              backgroundColor: 'transparent',
              fontSize: 13,
              color: '#374151',
              cursor: 'pointer',
            }}
          >
            Annuler
          </button>
          <button
            type="submit"
            form="affaire-form"
            disabled={saving}
            style={{
              padding: '9px 22px',
              borderRadius: 2,
              border: 'none',
              backgroundColor: 'var(--jga-orange)',
              color: 'white',
              fontSize: 13,
              fontWeight: 500,
              cursor: saving ? 'default' : 'pointer',
              opacity: saving ? 0.8 : 1,
            }}
          >
            {saving ? 'Enregistrement…' : isEdit ? 'Enregistrer' : "Créer l'affaire"}
          </button>
        </div>
      </div>
    </div>
  )
}
