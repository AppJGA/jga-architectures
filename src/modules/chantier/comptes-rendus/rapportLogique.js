// ─── Rapport PDF du compte rendu : logique pure ──────────────────────────────
//
// Sélection des remarques selon les réglages d'export, nom du fichier et
// description du document pour pdfmake. Sans navigateur : les images arrivent
// déjà prêtes (data URL JPEG) ; testée par tests/rapport.test.js.

import { infosStatut, estEnRetard, affichagePresence, grouperParZone, libelleZone, auteurExterieur, miseEnForme, COULEUR_SURLIGNE } from './crLogique'
import { estPartieRemarques, numeroterParties, groupesDestinataires, libelleLot, autresDestinataires, aPourDestinataire, destinatairesPlaces, remarquesInvitees, cleGroupe, aussiPour, champsDestinataire } from './remarquesLogique'
import { normaliserGeneralites } from './generalitesLogique'
import { estConvoqueAbsent, convocationDe, libelleConvoquesAbsents } from './convocationLogique'
import { estVieChantier, sectionVieChantier, sansVieChantier, entreesVieChantier, TITRE_VIE_CHANTIER } from './vieChantierLogique'

// Contenu du PDF, élément par élément (demande de l'agence, à la place de
// l'ancien choix « complet / synthèse ») : la page de garde est toujours
// imprimée, le reste se coche, tout coché par défaut.
export const REGLAGES_DEFAUT = {
  photoAffaire: true,       // photo de l'affaire sur la page de garde
  presences: true,
  coordonnees: true,        // adresse, e-mail et téléphone des participants
  convocations: true,       // prochaine réunion et convoqués
  generalites: true,
  remarques: true,
  closes: 'afficher',       // afficher | masquer
  destinataire: '',         // '' | lot:<id> | interlo:<id>
  inclureGenerales: true,   // version par destinataire : garder les remarques sans destinataire
  photos: 'petites',        // aucune | petites | grandes
  plans: 'les_deux',        // aucun | extraits | planches | les_deux
  zones: 'non',             // non (par lot) | grouper : regrouper les remarques par zone
  avancement: 'oui',        // oui | non : tableau d'avancement des lots
  vieChantier: true,        // Vie du chantier (migration 098), avant les remarques
  photosVie: 'mosaique',    // mosaique (4 carrés par ligne) | grandes (2 par ligne, entières)
}

export const PIED_AGENCE = 'JGA Architectes • 69 rue de la République, 69002 Lyon • contact@jga-architectes.fr'

// Un réglage mémorisé avant les cases à cocher peut porter `modele` : il
// n'a plus d'effet, le contenu se règle élément par élément
export function reglagesEffectifs(reglages) {
  const r = { ...REGLAGES_DEFAUT, ...reglages }
  delete r.modele
  return r
}

function sansDestinataire(r) {
  return !r.lot_id && !r.interlocuteur_id && !r.copie_destinataire && autresDestinataires(r).length === 0
}

/**
 * Sections du rapport selon les réglages. Quand un filtre retire des
 * remarques, les sous-sections et sections vides disparaissent ; sans filtre,
 * le rapport garde la structure complète du compte rendu.
 */
export function selectionnerSections(sections, reglages) {
  const r = reglagesEffectifs(reglages)
  const filtre = !!r.destinataire || r.closes === 'masquer'
  // Parties VI / VII : la remarque compte pour les destinataires sous
  // lesquels elle est placée dans cette partie (migration 096) — la version
  // d'un lot la prend là où le lot apparaît, pas sous un autre destinataire
  const garde = (rem, section) => {
    // La Vie du chantier vaut pour tous : gardée dans chaque version
    if (estVieChantier(section)) return true
    if (r.closes === 'masquer' && infosStatut(rem).clos) return false
    if (!r.destinataire) return true
    if (sansDestinataire(rem)) return r.inclureGenerales
    if (r.destinataire.startsWith('lot:') || r.destinataire.startsWith('interlo:')) {
      return estPartieRemarques(section)
        ? destinatairesPlaces(rem, section.type_section).includes(r.destinataire)
        : aPourDestinataire(rem, r.destinataire)
    }
    return true
  }
  return (sections ?? [])
    .map((s) => ({
      ...s,
      sousSections: (s.sousSections ?? [])
        .map((ss) => ({ ...ss, remarques: (ss.remarques ?? []).filter((rem) => garde(rem, s)) }))
        .filter((ss) => !filtre || ss.remarques.length > 0),
      directRemarques: (s.directRemarques ?? []).filter((rem) => garde(rem, s)),
      // Remarques de l'autre partie qui visent aussi un destinataire d'ici
      invitees: remarquesInvitees(sections ?? [], s.type_section).filter((rem) => garde(rem, s)),
    }))
    .filter((s) => !filtre || s.sousSections.length > 0 || s.directRemarques.length > 0 || s.invitees.length > 0)
}

/** Remarques du rapport, chacune une fois (une invitée peut avoir quitté sa partie). */
export function remarquesDesSections(sections) {
  const parId = new Map()
  for (const rem of (sections ?? []).flatMap((s) => [
    ...(s.sousSections ?? []).flatMap((ss) => ss.remarques ?? []),
    ...(s.directRemarques ?? []),
    ...(s.invitees ?? []),
  ])) if (!parId.has(rem.id)) parId.set(rem.id, rem)
  return [...parId.values()]
}

// « CR05 – Groupe scolaire – 2026-09-15 – Lot 2 Gros œuvre.pdf »
export function nomFichierCr(cr, affaire, versionPour) {
  const morceaux = [
    `CR${String(cr.numero).padStart(2, '0')}`,
    affaire?.nom,
    cr.date_reunion,
    versionPour,
  ].filter(Boolean).map((m) => String(m).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim())
  return `${morceaux.join(' – ')}.pdf`
}

// ─── Description du document ─────────────────────────────────────────────────

export const COULEUR = { orange: '#E8602C', texte: '#1F1B17', gris: '#5E5854', grisClair: '#9C9591', filet: '#E5E7EB' }
const PRESENCES = { p: ['P', '#2A8A4E'], r: ['R', '#E8602C'], a: ['A', '#B8412C'], e: ['E', '#5E5854'] }
const CATEGORIES = {
  moa: "Maître d'ouvrage", moe: "Maître d'œuvre", be: "Bureau d'études",
  ct: 'Contrôle technique', csps: 'CSPS', administration: 'Administration', autre: 'Autre',
}
export const LARGEUR_UTILE = 523 // A4 moins les marges

export function jour(d, options = { day: '2-digit', month: '2-digit', year: 'numeric' }) {
  return d ? new Date(`${d}T00:00:00`).toLocaleDateString('fr-FR', options) : ''
}

function destinataireDe(remarque, lots, interlocuteurs) {
  // Sous un groupe, le destinataire qui l'y a placée (migration 096)
  const rem = remarque._par ? { ...remarque, ...champsDestinataire(remarque._par) } : remarque
  if (rem.lot_id) {
    const l = (lots ?? []).find((x) => x.id === rem.lot_id)
    if (l) return libelleLot(l)
  }
  if (rem.interlocuteur_id) {
    const i = (interlocuteurs ?? []).find((x) => x.id === rem.interlocuteur_id)
    if (i) return [i.prenom, i.nom].filter(Boolean).join(' ') || i.organisation
  }
  return rem.copie_destinataire ?? null
}

export const tableauFin = {
  hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => COULEUR.filet,
  paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 4, paddingBottom: () => 4,
}

export function lignePhotos(photos, taille, largeurTotale = LARGEUR_UTILE * 0.84 - 12) {
  const parLigne = taille === 'grandes' ? 2 : 3
  const largeur = (largeurTotale - 8 * (parLigne - 1)) / parLigne
  const lignes = []
  for (let i = 0; i < photos.length; i += parLigne) {
    const morceau = photos.slice(i, i + parLigne)
    lignes.push({
      columnGap: 8, margin: [0, 0, 0, 6],
      columns: [
        ...morceau.map((ph) => ({
          width: largeur,
          stack: [
            { image: ph.image, fit: [largeur, largeur * 0.75] },
            ...(ph.legende ? [{ text: ph.legende, fontSize: 7, color: COULEUR.gris, margin: [0, 2, 0, 0] }] : []),
          ],
        })),
        ...Array(parLigne - morceau.length).fill({ width: largeur, text: '' }),
      ],
    })
  }
  return lignes
}

// Une remarque à plusieurs destinataires rappelle sous son texte les autres
// groupes où elle figure (migration 096)
function avecAussiPour(description, titres) {
  if (titres.length === 0) return description
  return { stack: [description, { text: `Aussi pour : ${titres.join(', ')}`, fontSize: 7, italics: true, color: COULEUR.gris, margin: [0, 2, 0, 0] }] }
}

function lignesRemarque(rem, contexte) {
  const { lots, interlocuteurs, dateReference, images, reglages, profils } = contexte
  const statut = infosStatut(rem)
  const retard = estEnRetard(rem, dateReference)
  // Sous l'intertitre de son lot (parties VI / VII), le destinataire n'est pas répété
  const destinataire = rem._sousSonLot ? null : destinataireDe(rem, lots, interlocuteurs)
  const lignes = [[
    {
      stack: [
        ...(rem.numero != null ? [{ text: `n°${rem.numero}`, fontSize: 7, color: COULEUR.grisClair }] : []),
        { text: [rem.est_nouveau ? { text: '» ', color: COULEUR.orange } : '', jour(rem.date_note) || '—'], fontSize: 8, color: COULEUR.gris },
        ...(destinataire ? [{ text: `(${destinataire})`, fontSize: 7, italics: true, color: COULEUR.gris }] : []),
        ...(rem._section ? [{ text: rem._section, fontSize: 7, color: COULEUR.grisClair }] : []),
        ...(!rem._section && libelleZone(rem, contexte.zones) ? [{ text: libelleZone(rem, contexte.zones), fontSize: 7, color: '#1B3A5C' }] : []),
        // L'observation d'un intervenant extérieur est signée : le lecteur doit
        // savoir qu'elle ne vient pas de l'agence (migration 050).
        ...(auteurExterieur(rem, profils) ? [{ text: auteurExterieur(rem, profils), fontSize: 7, italics: true, color: '#6B4E9B' }] : []),
      ],
    },
    // Mise en forme choisie pour toute la remarque (migration 056) ; une
    // remarque close reste grise et barrée, sans surlignage
    avecAussiPour({
      // Une proposition de l'IA pas encore validée ne figure que dans l'aperçu
      // d'un brouillon (la base refuse l'émission) : elle y est signalée
      text: rem.a_valider ? [rem.description, { text: '  (proposée, à valider)', italics: true, color: '#2F6FB5', bold: false }] : rem.description,
      decoration: statut.clos ? 'lineThrough' : undefined,
      color: statut.clos ? COULEUR.grisClair : COULEUR.texte,
      bold: miseEnForme(rem).gras,
      italics: miseEnForme(rem).italique,
      ...(miseEnForme(rem).surligne && !statut.clos && { background: COULEUR_SURLIGNE }),
    }, aussiPour(rem, { lots, interlocuteurs })),
    {
      stack: rem.date_echeance
        ? [
          { text: jour(rem.date_echeance), fontSize: 8, color: retard ? '#B8412C' : COULEUR.gris, bold: retard },
          ...(retard ? [{ text: 'EN RETARD', fontSize: 6.5, bold: true, color: 'white', background: '#B8412C' }] : []),
        ]
        : [{ text: '—', fontSize: 8, color: COULEUR.grisClair }],
    },
    {
      stack: [
        { text: statut.libelle, fontSize: 8, bold: true, color: statut.couleur },
        ...(statut.clos && rem.date_cloture ? [{ text: `le ${jour(rem.date_cloture)}`, fontSize: 7, color: COULEUR.gris }] : []),
      ],
    },
  ]]

  const photos = reglages.photos !== 'aucune' ? images.photos?.get(rem.id) ?? [] : []
  if (photos.length > 0) {
    lignes.push(['', { colSpan: 3, stack: lignePhotos(photos, reglages.photos) }, '', ''])
  }
  const extrait = ['extraits', 'les_deux'].includes(reglages.plans) ? images.extraits?.get(rem.id) : null
  if (extrait) {
    lignes.push(['', {
      colSpan: 3,
      stack: [
        { image: extrait.image, width: 220 },
        { text: extrait.legende, fontSize: 7, color: COULEUR.gris, margin: [0, 2, 0, 0] },
      ],
    }, '', ''])
  }
  // Suites (▶) : leur propre statut et leur propre échéance (migration 054).
  // Roboto n'a pas ▶ : « » » le remplace, comme pour une remarque nouvelle.
  for (const sr of rem.sous_remarques ?? []) {
    const st = infosStatut(sr)
    const retardSuite = estEnRetard(sr, dateReference)
    lignes.push([
      { text: [{ text: '» ', color: COULEUR.orange }, jour(sr.date_note) || '—'], fontSize: 7, color: COULEUR.gris, margin: [8, 0, 0, 0], fillColor: '#FAFAFA' },
      { text: sr.a_valider ? [sr.description, { text: '  (proposée, à valider)', italics: true, color: '#2F6FB5' }] : sr.description, fontSize: 8, color: st.clos ? COULEUR.grisClair : '#374151', decoration: st.clos ? 'lineThrough' : undefined, fillColor: '#FAFAFA' },
      sr.date_echeance
        ? { text: jour(sr.date_echeance), fontSize: 7.5, color: retardSuite ? '#B8412C' : COULEUR.gris, bold: retardSuite, fillColor: '#FAFAFA' }
        : { text: '', fillColor: '#FAFAFA' },
      { text: st.libelle, fontSize: 7.5, bold: true, color: st.clos ? COULEUR.grisClair : st.couleur, fillColor: '#FAFAFA' },
    ])
    // Les photos d'une suite sous elle, comme celles d'une remarque
    const photosSuite = reglages.photos !== 'aucune' ? images.photos?.get(sr.id) ?? [] : []
    if (photosSuite.length > 0) {
      lignes.push([{ text: '', fillColor: '#FAFAFA' }, { colSpan: 3, stack: lignePhotos(photosSuite, reglages.photos), fillColor: '#FAFAFA', margin: [8, 0, 0, 0] }, '', ''])
    }
  }
  return lignes
}

function tableauRemarques(remarques, contexte) {
  if (remarques.length === 0) return { text: 'Aucune remarque', italics: true, fontSize: 8, color: COULEUR.grisClair, margin: [0, 2, 0, 6] }
  return {
    margin: [0, 0, 0, 8],
    layout: tableauFin,
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: ['16%', '*', '14%', '16%'],
      body: [
        ['Note du', 'Description', 'Pour le', 'Statut'].map((t) => ({ text: t.toUpperCase(), fontSize: 7, bold: true, color: COULEUR.gris })),
        ...remarques.flatMap((r) => lignesRemarque(r, contexte)),
      ],
    },
  }
}

function tableauPresences(titre, lignes, colonnes) {
  if (lignes.length === 0) return []
  return [
    { text: titre, bold: true, fontSize: 10, margin: [0, 8, 0, 4] },
    {
      layout: { ...tableauFin, fillColor: (i) => (i === 0 ? COULEUR.texte : i % 2 === 0 ? '#FAFAFA' : null) },
      table: {
        headerRows: 1,
        widths: colonnes.map((c) => c.largeur),
        body: [
          colonnes.map((c) => ({ text: c.titre, bold: true, fontSize: 8, color: 'white' })),
          ...lignes.map((l) => colonnes.map((c) => c.cellule(l))),
        ],
      },
    },
  ]
}

// Un convoqué absent : la case rouge dit aussi « convoqué », lisible
// d'un coup d'œil sur la feuille imprimée.
const cellulePresence = ({ p, absentConvoque }) => {
  const [lettre, couleur] = PRESENCES[p.presence] ?? ['—', null]
  if (absentConvoque) {
    return { stack: [{ text: lettre, bold: true, fontSize: 8 }, { text: 'convoqué', fontSize: 6 }], color: 'white', fillColor: couleur, alignment: 'center' }
  }
  return couleur
    ? { text: lettre, bold: true, color: 'white', fillColor: couleur, alignment: 'center', fontSize: 8 }
    : { text: '—', color: COULEUR.grisClair, alignment: 'center', fontSize: 8 }
}
const celluleConvoque = ({ p }) => ({ text: p.convoque ? `Oui${p.heure_convocation ? ` ${p.heure_convocation.slice(0, 5)}` : ''}` : '—', fontSize: 8, color: p.convoque ? '#2A8A4E' : COULEUR.grisClair })
const celluleContact = ({ v }) => ({ stack: [v.email, v.telephone, v.telephonePortable].filter(Boolean).map((t) => ({ text: t, fontSize: 8 })) })

/**
 * Description pdfmake du compte rendu.
 * @param donnees { cr, affaire, sections (déjà sélectionnées), presences, lots,
 *   interlocuteurs, reglages, versionPour, images: { logo, photos: Map, extraits: Map, planches: [] } }
 */
export function definitionPdf({ cr, affaire, sections, presences, convocations = new Map(), generalites = null, lots, interlocuteurs, zones = [], avancement = [], profils = [], reglages: brut, versionPour, images = {} }) {
  const reglages = reglagesEffectifs(brut)
  const num = String(cr.numero).padStart(2, '0')
  const contexte = { lots, interlocuteurs, zones, profils, dateReference: cr.date_reunion, images, reglages }
  // Vie du chantier (migration 098) : sa propre partie, avant les remarques.
  // Décochée, elle ne décale plus les numéros des parties suivantes.
  const vie = sectionVieChantier(sections)
  const vieImprimee = reglages.vieChantier && entreesVieChantier(vie).length > 0
  const sectionsRemarques = vie && !vieImprimee && entreesVieChantier(vie).length > 0
    ? numeroterParties(sansVieChantier(sections), normaliserGeneralites(generalites).parties.length)
    : sansVieChantier(sections)
  const prochaine = cr.date_prochaine_reunion
    ? `${jour(cr.date_prochaine_reunion, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${cr.heure_prochaine_reunion ? ` à ${cr.heure_prochaine_reunion.slice(0, 5)}` : ''}`
    : 'À définir'

  // Regroupement par zone : la structure en sections laisse place aux zones du
  // planning, le titre de section restant rappelé sur chaque remarque.
  const contenuZones = () => {
    const toutes = sectionsRemarques.flatMap((s) => [
      ...(s.sousSections ?? []).flatMap((ss) => (ss.remarques ?? []).map((r) => ({ ...r, _section: `${s.numero_romain} · ${ss.code}` }))),
      ...(s.directRemarques ?? []).map((r) => ({ ...r, _section: s.numero_romain })),
      // Une invitée seulement si sa partie l'a écartée (version d'un destinataire)
      ...(s.invitees ?? []).map((r) => ({ ...r, _section: s.numero_romain })),
    ])
    const vues = new Set()
    const avecSection = toutes.filter((r) => !vues.has(r.id) && vues.add(r.id))
    return grouperParZone(avecSection, zones).map((g) => ({
      stack: [
        {
          margin: [0, 10, 0, 6],
          table: { widths: ['*'], body: [[{ text: (g.libelle ?? 'Sans zone').toUpperCase(), bold: true, fontSize: 10.5, fillColor: '#F2F5F9' }]] },
          layout: { hLineWidth: (i) => (i === 1 ? 1.2 : 0), vLineWidth: () => 0, hLineColor: () => '#1B3A5C', paddingLeft: () => 6, paddingTop: () => 5, paddingBottom: () => 5 },
        },
        tableauRemarques(g.elements, contexte),
      ],
    }))
  }

  // Parties VI et VII : un intertitre par destinataire (lot, rôle), comme les
  // sous-sections des autres parties
  const contenuPartie = (s) => {
    const remarques = [...(s.directRemarques ?? []), ...(s.sousSections ?? []).flatMap((ss) => ss.remarques ?? []), ...(s.invitees ?? remarquesInvitees(sectionsRemarques, s.type_section))]
    if (remarques.length === 0) return [tableauRemarques([], contexte)]
    // Une remarque à plusieurs destinataires sous chacun d'eux ; dans la
    // version d'un destinataire, sous lui seul (« À attribuer » gardé)
    const groupes = groupesDestinataires(remarques, { lots, interlocuteurs }, { type: s.type_section })
    const cleVersion = reglages.destinataire ? cleGroupe(reglages.destinataire, { lots, interlocuteurs }) : null
    const affiches = reglages.destinataire ? groupes.filter((g) => g.cle === 'aucun' || g.cle === cleVersion) : groupes
    return affiches.flatMap((g) => [
      { text: g.titre, bold: true, fontSize: 9.5, margin: [2, 2, 0, 4] },
      tableauRemarques(g.cle.startsWith('lot:') ? g.remarques.map((r) => ({ ...r, _sousSonLot: true })) : g.remarques, contexte),
    ])
  }

  // Sections « générales » sans aucune remarque (anciens modèles I à V) : rien à
  // imprimer, les généralités les remplacent
  const sansRemarque = (s) => (s.directRemarques ?? []).length === 0 && (s.sousSections ?? []).every((ss) => (ss.remarques ?? []).length === 0)
  const sectionsImprimees = sectionsRemarques.filter((s) => estPartieRemarques(s) || s.type_section === 'intervenants' || !sansRemarque(s))

  const contenuSections = sectionsImprimees.map((s) => ({
    stack: [
      {
        margin: [0, 10, 0, 6],
        table: { widths: ['*'], body: [[{ text: [{ text: `${s.numero_romain}  `, color: COULEUR.orange }, (s.titre ?? '').toUpperCase()], bold: true, fontSize: 10.5, fillColor: '#FFF8F5' }]] },
        layout: { hLineWidth: (i) => (i === 1 ? 1.2 : 0), vLineWidth: () => 0, hLineColor: () => COULEUR.orange, paddingLeft: () => 6, paddingTop: () => 5, paddingBottom: () => 5 },
      },
      ...(estPartieRemarques(s) ? contenuPartie(s) : [
      ...(s.sousSections ?? []).flatMap((ss) => [
        { text: `${ss.code} — ${ss.titre}`, bold: true, fontSize: 9.5, margin: [2, 2, 0, 4] },
        tableauRemarques(ss.remarques ?? [], contexte),
      ]),
      ...((s.directRemarques ?? []).length > 0 || (s.sousSections ?? []).length === 0
        ? [tableauRemarques(s.directRemarques ?? [], contexte)]
        : []),
      ]),
    ],
  }))

  const planches = ['planches', 'les_deux'].includes(reglages.plans) ? images.planches ?? [] : []

  return {
    pageSize: 'A4',
    pageMargins: [36, 36, 36, 44],
    info: { title: `Compte rendu n°${num}${affaire?.nom ? ` — ${affaire.nom}` : ''}`, author: 'JGA Architectes' },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: COULEUR.texte, lineHeight: 1.15 },
    footer: piedPdf,
    content: [
      ...entetePdf({
        logo: images.logo,
        titre: `Réunion n°${num}`,
        sousTitre: cr.date_reunion ? jour(cr.date_reunion, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Date non définie',
        emis: cr.statut === 'emis', dateEmission: cr.date_emission, versionPour,
      }),
      // Page de garde : toujours imprimée
      ...(reglages.photoAffaire && images.photoAffaire ? [{ image: images.photoAffaire, width: LARGEUR_UTILE, margin: [0, 0, 0, 8] }] : []),
      blocAffaire(affaire),
      ...(reglages.convocations ? [{
        table: { widths: ['auto', '*'], body: [[{ text: 'PROCHAINE RÉUNION', bold: true, fontSize: 8, color: COULEUR.orange }, { text: prochaine, bold: true }]] },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => '#FDEFE9', paddingLeft: () => 8, paddingTop: () => 5, paddingBottom: () => 5 },
        margin: [0, 0, 0, 6],
      }] : []),
      // Les convocations ont leur colonne dans la feuille de présence ; sans
      // elle, une liste à part
      ...(reglages.presences ? blocsPresences(presences, reglages.coordonnees, convocations, { colonneConvoque: reglages.convocations }) : []),
      ...(reglages.convocations && !reglages.presences ? blocConvoques(presences) : []),
      ...(reglages.avancement === 'oui' ? blocAvancement(avancement) : []),
      ...(reglages.generalites ? blocGeneralites(generalites) : []),
      ...(vieImprimee ? blocVieChantier(vie, contexte) : []),
      ...(reglages.remarques ? (reglages.zones === 'grouper' ? contenuZones() : contenuSections) : []),
      ...blocPlanches(planches),
    ],
  }
}

// ─── Vie du chantier (migration 098) ─────────────────────────────────────────

// Un ancien réglage « petites » vaut la mosaïque
export const modePhotosVie = (valeur) => (valeur === 'grandes' ? 'grandes' : 'mosaique')

export const PHOTOS_PAR_LIGNE_MOSAIQUE = 4
const ECART_MOSAIQUE = 6

/**
 * Mosaïque de vignettes carrées (déjà recadrées), quatre par ligne, sur
 * toute la largeur. Une ligne ne se coupe pas d'une page à l'autre.
 */
export function mosaiquePhotos(photos, largeurTotale = LARGEUR_UTILE - 4, parLigne = PHOTOS_PAR_LIGNE_MOSAIQUE) {
  const cote = (largeurTotale - ECART_MOSAIQUE * (parLigne - 1)) / parLigne
  const lignes = []
  for (let i = 0; i < photos.length; i += parLigne) {
    const morceau = photos.slice(i, i + parLigne)
    lignes.push({
      columnGap: ECART_MOSAIQUE, margin: [0, 0, 0, ECART_MOSAIQUE], unbreakable: true,
      columns: [
        ...morceau.map((ph) => ({
          width: cote,
          stack: [
            { image: ph.image, width: cote, height: cote },
            ...(ph.legende ? [{ text: ph.legende, fontSize: 7, color: COULEUR.gris, margin: [0, 2, 0, 0] }] : []),
          ],
        })),
        ...Array(parLigne - morceau.length).fill({ width: cote, text: '' }),
      ],
    })
  }
  return lignes
}

// Une entrée : sa zone, son texte (retours à la ligne gardés : souvent une
// liste), puis la mosaïque de ses photos sur toute la largeur. Pas de
// tableau : une entrée aux nombreuses photos doit pouvoir passer la page.
export function blocVieChantier(section, { zones = [], images = {}, reglages }) {
  const entrees = entreesVieChantier(section)
  if (entrees.length === 0) return []
  const mode = modePhotosVie(reglages?.photosVie)
  return [{
    stack: [
      {
        margin: [0, 10, 0, 6],
        table: { widths: ['*'], body: [[{ text: [{ text: `${section.numero_romain}  `, color: COULEUR.orange }, TITRE_VIE_CHANTIER], bold: true, fontSize: 10.5, fillColor: '#FFF8F5' }]] },
        layout: { hLineWidth: (i) => (i === 1 ? 1.2 : 0), vLineWidth: () => 0, hLineColor: () => COULEUR.orange, paddingLeft: () => 6, paddingTop: () => 5, paddingBottom: () => 5 },
      },
      ...entrees.map((e, i) => {
        const zone = libelleZone(e, zones)
        const forme = miseEnForme(e)
        const photos = images.photosVie?.get(e.id) ?? []
        return {
          margin: [2, i === 0 ? 0 : 4, 0, 6],
          stack: [
            // Un filet sépare deux entrées
            ...(i > 0 ? [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: LARGEUR_UTILE - 4, y2: 0, lineWidth: 0.5, lineColor: COULEUR.filet }], margin: [0, 0, 0, 8] }] : []),
            ...(zone ? [{ text: zone, fontSize: 7.5, color: '#1B3A5C', margin: [0, 0, 0, 2] }] : []),
            ...(e.description ? [{
              text: e.description, margin: [0, 0, 0, photos.length > 0 ? 8 : 0],
              bold: forme.gras, italics: forme.italique, ...(forme.surligne && { background: COULEUR_SURLIGNE }),
            }] : []),
            ...(mode === 'mosaique' ? mosaiquePhotos(photos) : lignePhotos(photos, 'grandes', LARGEUR_UTILE - 4)),
          ],
        }
      }),
    ],
  }]
}

// ─── Généralités (parties I à V, migration 055) ──────────────────────────────

export function blocGeneralites(brut) {
  const { parties } = normaliserGeneralites(brut)
  // Pas de date : des généralités valent pour tous les comptes rendus. Une
  // suite est décalée et marquée « » » (Roboto n'a pas ▶).
  const lignes = (paragraphes) => paragraphes.filter((p) => p.texte.trim()).map((p) => [
    { text: [p.suite ? { text: '» ', color: COULEUR.orange } : '', p.texte], fontSize: 8.5, color: '#1B3A5C', margin: [p.suite ? 14 : 0, 0, 0, 0] },
  ])
  const tableau = (paragraphes) => {
    const corps = lignes(paragraphes)
    if (corps.length === 0) return []
    return [{
      margin: [0, 0, 0, 6], layout: tableauFin,
      table: { widths: ['*'], dontBreakRows: true, body: corps },
    }]
  }
  return parties
    .filter((p) => p.titre.trim() || p.paragraphes.length > 0 || p.rubriques.length > 0)
    .map((p) => ({
      stack: [
        {
          margin: [0, 10, 0, 6],
          table: { widths: ['*'], body: [[{ text: [{ text: `${p.numero_romain}  `, color: COULEUR.orange }, p.titre.toUpperCase()], bold: true, fontSize: 10.5, fillColor: '#FFF8F5' }]] },
          layout: { hLineWidth: (i) => (i === 1 ? 1.2 : 0), vLineWidth: () => 0, hLineColor: () => COULEUR.orange, paddingLeft: () => 6, paddingTop: () => 5, paddingBottom: () => 5 },
        },
        ...tableau(p.paragraphes),
        ...p.rubriques
          .filter((r) => r.paragraphes.some((x) => x.texte.trim()))
          .flatMap((r) => [
            { text: [r.code, r.titre].filter(Boolean).join('-'), bold: true, fontSize: 9.5, margin: [2, 2, 0, 4] },
            ...tableau(r.paragraphes),
          ]),
      ],
    }))
}

// ─── Blocs communs aux documents (compte rendu, OPR) ─────────────────────────

export function piedPdf(page, pages) {
  return {
    margin: [36, 14, 36, 0],
    columns: [
      { text: PIED_AGENCE, fontSize: 7, color: COULEUR.gris },
      { text: `Page ${page} / ${pages}`, fontSize: 7, color: COULEUR.gris, alignment: 'right', width: 70 },
    ],
  }
}

export function entetePdf({ logo, titre, sousTitre, emis, dateEmission, versionPour }) {
  return [
    {
      columns: [
        logo ? { image: logo, fit: [90, 44], width: 100 } : { text: '', width: 100 },
        {
          width: '*', alignment: 'center',
          stack: [
            { text: titre, fontSize: 20, bold: true },
            { text: sousTitre, fontSize: 13, color: COULEUR.orange },
          ],
        },
        {
          width: 100, alignment: 'right', fontSize: 8,
          stack: emis
            ? [{ text: 'Émis', bold: true, color: '#2A8A4E' }, ...(dateEmission ? [{ text: `le ${new Date(dateEmission).toLocaleDateString('fr-FR')}`, color: COULEUR.gris }] : [])]
            : [{ text: 'Brouillon', color: COULEUR.grisClair }],
        },
      ],
    },
    { canvas: [{ type: 'line', x1: 0, y1: 6, x2: LARGEUR_UTILE, y2: 6, lineWidth: 1.5, lineColor: COULEUR.orange }], margin: [0, 0, 0, 10] },
    ...(versionPour ? [{ text: `Version pour : ${versionPour}`, bold: true, fontSize: 10, color: COULEUR.orange, margin: [0, 0, 0, 8] }] : []),
  ]
}

export function blocAffaire(affaire) {
  return {
    table: {
      widths: ['*', 70, '*', '*'],
      body: [
        ['Affaire', 'Code', 'Adresse', "Maître d'ouvrage"].map((t) => ({ text: t.toUpperCase(), fontSize: 7, color: COULEUR.gris })),
        [
          { text: affaire?.nom ?? '—', bold: true },
          { text: affaire?.code_affaire ?? '—' },
          { text: [affaire?.projet_adresse, affaire?.projet_commune].filter(Boolean).join(' ') || '—' },
          { text: affaire?.moa_nom ?? '—' },
        ],
      ],
    },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => '#F5F5F5', paddingLeft: () => 8, paddingTop: () => 3, paddingBottom: () => 3 },
    margin: [0, 0, 0, 8],
  }
}

/** Feuille de présence : légende, interlocuteurs, entreprises (coordonnées si `complet`) */
export function blocsPresences(presences, complet, convocations = new Map(), { colonneConvoque = true } = {}) {
  const participants = (presences ?? []).map((p) => ({ p, v: affichagePresence(p), absentConvoque: estConvoqueAbsent(p, convocations) }))
  const interlos = participants.filter((l) => l.v.type === 'interlocuteur').sort((a, b) => a.v.ordre - b.v.ordre)
  const entreprises = participants.filter((l) => l.v.type === 'entreprise').sort((a, b) => (a.v.lotNumero ?? 99) - (b.v.lotNumero ?? 99))

  const colonnesInterlos = [
    { titre: 'Rôle', largeur: 80, cellule: ({ v }) => ({ text: v.categorieLabel || CATEGORIES[v.categorie] || v.categorie || '', fontSize: 8, color: COULEUR.gris }) },
    { titre: 'Contact', largeur: '*', cellule: ({ v }) => ({ stack: [{ text: v.prenom || v.nom !== v.organisation ? v.nom : '', bold: true, fontSize: 8 }, ...(v.organisation ? [{ text: v.organisation, fontSize: 7.5, color: COULEUR.gris }] : [])] }) },
    ...(complet ? [
      { titre: 'Adresse', largeur: 100, cellule: ({ v }) => ({ text: v.adresse ?? '', fontSize: 7.5 }) },
      { titre: 'Email / Tél', largeur: 110, cellule: celluleContact },
    ] : []),
    { titre: 'Présence', largeur: 44, cellule: cellulePresence },
    ...(colonneConvoque ? [{ titre: 'Convoqué', largeur: 50, cellule: celluleConvoque }] : []),
  ]
  const colonnesEntreprises = [
    { titre: 'Lot', largeur: 110, cellule: ({ v }) => ({ text: v.lotNom ? `Lot ${v.lotNumeroAffiche ?? ''} — ${v.lotNom}` : '—', fontSize: 8 }) },
    { titre: 'Entreprise', largeur: '*', cellule: ({ v }) => ({ stack: [{ text: v.entreprise ?? '—', bold: true, fontSize: 8 }, ...(v.contact ? [{ text: v.contact, fontSize: 7.5, color: COULEUR.gris }] : [])] }) },
    ...(complet ? [{ titre: 'Email / Tél', largeur: 120, cellule: celluleContact }] : []),
    { titre: 'Présence', largeur: 44, cellule: cellulePresence },
    ...(colonneConvoque ? [{ titre: 'Convoqué', largeur: 50, cellule: celluleConvoque }] : []),
  ]

  return [
    ...(participants.length > 0 ? [{ text: 'Présence : P présent · R retard · A absent · E excusé', fontSize: 7.5, color: COULEUR.gris, margin: [0, 2, 0, 0] }] : []),
    ...ligneConvoquesAbsents(participants.filter((l) => l.absentConvoque), convocations),
    ...tableauPresences('Personnes relatives au projet', interlos, colonnesInterlos),
    ...tableauPresences('Entreprises', entreprises, colonnesEntreprises),
  ]
}

/** Convoqués à la prochaine réunion, quand la feuille de présence n'est pas imprimée */
export function blocConvoques(presences) {
  const convoques = (presences ?? []).filter((p) => p.convoque).map((p) => ({ p, v: affichagePresence(p) }))
  if (convoques.length === 0) return []
  const nom = ({ v }) => (v.type === 'entreprise'
    ? [v.entreprise ?? '—', v.lotNom ? `lot ${[v.lotNumeroAffiche, v.lotNom].filter((x) => x != null && x !== '').join(' ')}` : null].filter(Boolean).join(' — ')
    : [v.nom || v.organisation || '—', v.organisation && v.nom !== v.organisation ? v.organisation : null].filter(Boolean).join(' — '))
  return tableauPresences('Convoqués à la prochaine réunion', convoques, [
    { titre: 'Participant', largeur: '*', cellule: (l) => ({ text: nom(l), fontSize: 8 }) },
    { titre: 'Heure', largeur: 60, cellule: ({ p }) => ({ text: p.heure_convocation ? p.heure_convocation.slice(0, 5) : '—', fontSize: 8 }) },
  ])
}

/** « 2 convoqués absents (convocation du CR n°2) : Plomberie Martin (lot 3), … » */
function ligneConvoquesAbsents(absents, convocations) {
  if (!absents.length) return []
  const numero = convocationDe(absents[0].p, convocations)?.numero
  const noms = absents.map(({ v }) => (v.type === 'entreprise'
    ? `${v.entreprise ?? '—'}${v.lotNom ? ` (lot ${[v.lotNumeroAffiche, v.lotNom].filter((x) => x != null && x !== '').join(' ')})` : ''}`
    : (v.nom || v.organisation || '—')))
  return [{
    text: [
      { text: `${libelleConvoquesAbsents(absents.length)}${numero != null ? ` (convocation du CR n°${numero})` : ''} : `, bold: true },
      noms.join(', '),
    ],
    fontSize: 8, color: '#B8412C', margin: [0, 3, 0, 0],
  }]
}

/**
 * Tableau d'avancement des lots. Les lignes arrivent calculées
 * (`avancementLogique.js`) : ce sont celles du jour de la réunion, ou celles
 * figées à l'émission.
 */
export function blocAvancement(lignes) {
  if (!lignes?.length) return []
  const total = lignes.reduce((acc, l) => {
    acc.jours += l.jours
    acc.realise += l.realise * l.jours
    acc.prevu += l.prevu * l.jours
    return acc
  }, { jours: 0, realise: 0, prevu: 0 })
  const moyenne = (v) => (total.jours ? Math.round(v / total.jours) : 0)
  const ecart = (l) => {
    const e = l.realise - l.prevu
    return { text: e === 0 ? '—' : `${e > 0 ? '+' : ''}${e} pts`, fontSize: 8, alignment: 'right', color: e <= -5 ? '#B8412C' : e >= 5 ? '#2A8A4E' : COULEUR.gris }
  }

  return [
    { text: 'AVANCEMENT DES LOTS', bold: true, fontSize: 10.5, color: COULEUR.orange, margin: [0, 10, 0, 4] },
    {
      layout: { ...tableauFin, fillColor: (i) => (i === 0 ? COULEUR.texte : i % 2 === 0 ? '#FAFAFA' : null) },
      table: {
        headerRows: 1,
        widths: ['*', 50, 50, 60],
        body: [
          [
            { text: 'Lot', bold: true, fontSize: 8, color: 'white' },
            { text: 'Réalisé', bold: true, fontSize: 8, color: 'white', alignment: 'right' },
            { text: 'Prévu', bold: true, fontSize: 8, color: 'white', alignment: 'right' },
            { text: 'Écart', bold: true, fontSize: 8, color: 'white', alignment: 'right' },
          ],
          ...lignes.map((l) => [
            { text: l.nom, fontSize: 8 },
            { text: `${l.realise} %`, fontSize: 8, bold: true, alignment: 'right' },
            { text: `${l.prevu} %`, fontSize: 8, color: COULEUR.gris, alignment: 'right' },
            ecart(l),
          ]),
          [
            { text: 'Opération', bold: true, fontSize: 8 },
            { text: `${moyenne(total.realise)} %`, bold: true, fontSize: 8, alignment: 'right' },
            { text: `${moyenne(total.prevu)} %`, fontSize: 8, color: COULEUR.gris, alignment: 'right' },
            ecart({ realise: moyenne(total.realise), prevu: moyenne(total.prevu) }),
          ],
        ],
      },
    },
  ]
}

export function blocPlanches(planches) {
  if (!planches?.length) return []
  return [
    { text: 'PLANS', bold: true, fontSize: 10.5, color: COULEUR.orange, pageBreak: 'before', margin: [0, 0, 0, 8] },
    ...planches.map((p) => ({
      unbreakable: true, margin: [0, 0, 0, 14],
      stack: [
        { text: p.titre, bold: true, fontSize: 10, margin: [0, 0, 0, 4] },
        { image: p.image, fit: [LARGEUR_UTILE, 700], alignment: 'center' },
      ],
    })),
  ]
}
