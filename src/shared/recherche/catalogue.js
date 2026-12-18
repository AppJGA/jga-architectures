// ─── Catalogue de la recherche du bandeau ────────────────────────────────────
//
// Tout ce que la barre « Rechercher un réglage » sait trouver. Une entrée :
//   titre      ce que l'on cherche (« TVA de l'affaire »)
//   lieu       où cela se trouve (« Fiche de l'affaire › Financier »)
//   motsCles   synonymes qu'on taperait (sans souci d'accents ni de majuscules)
//   portee     'affaire' (défaut) ou 'portail'
//   module     chemin du module (manifeste), absent = vue d'ensemble de l'affaire
//   chemin     adresse fixe (pages hors affaire)
//   ouvrir     code de la fenêtre à ouvrir : lu par `useOuvertureRecherche`
//              dans la page visée (un test vérifie que chaque code y est traité)
//   champ      repère `data-recherche` du champ à mettre en évidence
//   params     paramètres d'adresse propres (onglet, vue…)
//   exige      'modifier' (collaborateur) ou 'fiche' (responsable) : sinon
//              l'entrée reste affichée en gris, avec la raison
//   periode    'etude' | 'chantier' : passe devant pendant cette période
//   exterieur  visible d'un intervenant extérieur (visites seulement)
//   acces      'gestion' | 'facturation' | 'outils' | 'admin' (portail)
//
// **Toute nouvelle fenêtre de réglage reçoit son entrée ici**, et sa page
// traite son code (`useOuvertureRecherche`).

const FICHE = 'Fiche de l’affaire'
const fiche = (titre, champ, motsCles, rubrique) => ({
  titre, lieu: rubrique ? `${FICHE} › ${rubrique}` : FICHE, ouvrir: 'fiche', champ, motsCles, exige: 'fiche',
})

const PL_ETUDE = 'Planning d’étude'
const PL_CHANTIER = 'Planning chantier'
const FIN_ETUDE = 'Suivi financier d’étude'
const FIN_CHANTIER = 'Suivi financier du chantier'
const LOTS = 'Entreprises & Lots'
const VISITES = 'Visites de chantier'
const UNE_VISITE = 'Visite en cours'

const visite = (titre, vue, motsCles, extra = {}) => ({
  titre, lieu: `${VISITES} › ${UNE_VISITE}`, module: 'comptes-rendus', ouvrir: 'visite',
  params: { vue }, motsCles, periode: 'chantier', exterieur: true, ...extra,
})

export const CATALOGUE = [
  // ── Portail ────────────────────────────────────────────────────────────────
  { portee: 'portail', titre: 'Nouvelle affaire', lieu: 'Portail des affaires', ouvrir: 'nouvelle-affaire', motsCles: ['créer', 'ajouter', 'projet', 'dossier'] },
  { portee: 'portail', titre: 'Carnet d’adresses', lieu: 'Accueil', chemin: '/carnet-adresses', motsCles: ['contacts', 'entreprises', 'interlocuteurs', 'annuaire', 'BET', 'téléphone'] },
  { portee: 'portail', titre: 'Boîte à outils', lieu: 'Accueil', chemin: '/tools', acces: 'outils', motsCles: ['outils', 'convertisseur', 'HEIC', 'aplatisseur', 'analyseur', 'réglementaire'] },
  { portee: 'portail', titre: 'Gestion d’agence', lieu: 'Accueil', chemin: '/gestion-agence', acces: 'gestion', motsCles: ['associés', 'calendrier des rendus', 'suivi des tâches', 'direction'] },
  { portee: 'portail', titre: 'Facturation', lieu: 'Accueil', chemin: '/facturation', acces: 'facturation', motsCles: ['factures', 'à facturer', 'notifications', 'administratif'] },
  { portee: 'portail', titre: 'Gestion de l’application', lieu: 'Accueil', chemin: '/gestion-application', acces: 'admin', motsCles: ['stockage', 'comptes', 'crédits', 'API', 'administrateur'] },

  // ── Fiche de l'affaire ────────────────────────────────────────────────────
  fiche('TVA de l’affaire', 'tva', ['taux', 'TVA', '20 %', '10 %', '5,5 %', 'TTC', 'taxe'], 'Financier'),
  fiche('Enveloppe globale initiale', 'enveloppe', ['budget', 'montant', 'HT', 'coût', 'estimation'], 'Financier'),
  fiche('Montant des travaux', 'travaux', ['travaux HT', 'budget', 'montant'], 'Financier'),
  fiche('Honoraires de l’architecte', 'honoraires', ['honoraires', 'mission', 'rémunération', 'HT'], 'Financier'),
  fiche('Surfaces (plancher, habitable, terrain)', 'surfaces', ['SDP', 'SHAB', 'm²', 'surface'], 'Financier'),
  fiche('Seuil d’aléas contractuels', 'aleas', ['aléas', 'seuil', 'pourcentage', 'imprévus'], 'Financier'),
  fiche('Code et numéro de l’affaire', 'code', ['code', 'numéro', 'référence'], 'Identification'),
  fiche('Nom de l’affaire', 'nom', ['nom', 'intitulé', 'renommer'], 'Identification'),
  fiche('Phase de l’affaire', 'phase', ['phase', 'ESQ', 'APS', 'APD', 'AVP', 'PRO', 'DCE', 'chantier', 'livrée', 'étape'], 'Identification'),
  fiche('Maître d’ouvrage', 'moa', ['MOA', 'client', 'maître d’ouvrage', 'adresse', 'téléphone', 'email'], 'Maître d’ouvrage'),
  fiche('Adresse du terrain', 'site', ['adresse', 'commune', 'code postal', 'ville', 'site'], 'Site du projet'),
  fiche('Références cadastrales', 'cadastre', ['cadastre', 'parcelle', 'section', 'superficie'], 'Site du projet'),
  fiche('Statut du terrain', 'terrain', ['terrain', 'propriété', 'statut'], 'Site du projet'),
  fiche('Viabilités existantes', 'viabilites', ['viabilités', 'réseaux', 'eau', 'électricité', 'assainissement'], 'Site du projet'),
  fiche('Documents disponibles', 'documents', ['géomètre', 'étude de sol', 'relevé', 'documents'], 'Documents disponibles'),
  fiche('Calendrier des phases', 'calendrier', ['dates', 'ESQ', 'AVP', 'PRO', 'DCE', 'permis de construire', 'PC', 'dépôt', 'obtention', 'démarrage', 'livraison'], 'Calendrier'),
  fiche('Programme et souhaits du maître d’ouvrage', 'programme', ['programme', 'impératifs', 'souhaits', 'prestations'], 'Programme & Notes'),
  fiche('Notes internes', 'notes', ['notes', 'remarques', 'mémo'], 'Programme & Notes'),
  fiche('Photo de couverture', 'photo', ['photo', 'image', 'couverture', 'illustration'], null),
  { titre: 'Interlocuteurs de l’affaire', lieu: 'Vue d’ensemble › Contacts', ouvrir: 'contacts', exige: 'modifier', motsCles: ['contacts', 'intervenants', 'BET', 'bureau d’études', 'MOA', 'assistant', 'carnet'] },
  { titre: 'Exporter les contacts (vCard, Outlook)', lieu: 'Vue d’ensemble › Contacts', ouvrir: 'export-contacts', champ: 'contacts', motsCles: ['vcf', 'vCard', 'Outlook', 'CSV', 'téléphone', 'carnet'] },
  { titre: 'Équipe projet et droits', lieu: 'Vue d’ensemble', ouvrir: 'equipe', motsCles: ['collaborateurs', 'équipe', 'droits', 'partager', 'responsable', 'inviter', 'extérieur'] },

  // ── Planning d'étude ──────────────────────────────────────────────────────
  { titre: PL_ETUDE, lieu: 'Phase Étude', module: 'planning-etude', periode: 'etude', motsCles: ['planning', 'gantt', 'calendrier'] },
  { titre: 'Nouvelle phase d’étude', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'nouvelle-phase', exige: 'modifier', periode: 'etude', motsCles: ['ajouter', 'phase', 'barre'] },
  { titre: 'Périodes bloquées et congés', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'periodes', exige: 'modifier', periode: 'etude', motsCles: ['congés', 'vacances', 'fermeture', 'bloquées', 'jours fériés'] },
  { titre: 'Échéances du planning d’étude', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'echeances', exige: 'modifier', periode: 'etude', motsCles: ['échéance', 'jalon', 'rendu', 'date', 'Notion', 'facturer'] },
  { titre: 'Importer un planning d’une autre affaire', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'import-planning', exige: 'modifier', periode: 'etude', motsCles: ['importer', 'reprendre', 'copier', 'modèle'] },
  { titre: 'Exporter le planning d’étude en PDF', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'export-pdf', periode: 'etude', motsCles: ['export', 'PDF', 'imprimer', 'A3'] },
  { titre: 'Options d’affichage du planning d’étude', lieu: PL_ETUDE, module: 'planning-etude', ouvrir: 'affichage', periode: 'etude', motsCles: ['affichage', 'zoom', 'hauteur', 'lignes', 'options'] },

  // ── Suivi financier d'étude ───────────────────────────────────────────────
  { titre: FIN_ETUDE, lieu: 'Phase Étude', module: 'financier-etude', periode: 'etude', motsCles: ['finances', 'honoraires', 'argent'] },
  { titre: 'Renseigner une phase (honoraires)', lieu: FIN_ETUDE, module: 'financier-etude', ouvrir: 'phase-financiere', exige: 'modifier', periode: 'etude', motsCles: ['honoraires', 'avenant', 'phase', 'estimation'] },
  { titre: 'Ajouter une estimation par lot', lieu: FIN_ETUDE, module: 'financier-etude', ouvrir: 'estimation', exige: 'modifier', periode: 'etude', motsCles: ['estimation', 'lot', 'coût', 'travaux'] },
  { titre: 'Enveloppe globale initiale', lieu: FIN_ETUDE, module: 'financier-etude', ouvrir: 'enveloppe-etude', champ: 'enveloppe-etude', exige: 'fiche', periode: 'etude', motsCles: ['budget', 'montant', 'HT'] },

  // ── Pièces écrites ────────────────────────────────────────────────────────
  { titre: 'Pièces écrites', lieu: 'Module', module: 'pieces-ecrites', motsCles: ['CCTP', 'DPGF', 'articles', 'chercher'] },
  { titre: 'Importer des CCTP et DPGF', lieu: 'Pièces écrites', module: 'pieces-ecrites', ouvrir: 'import-pieces', exige: 'modifier', motsCles: ['CCTP', 'DPGF', 'importer', 'PDF', 'Excel'] },
  { titre: 'Dossier d’analyse de conformité par l’IA', lieu: 'Pièces écrites', module: 'pieces-ecrites', ouvrir: 'dossier-ia', motsCles: ['Claude', 'IA', 'conformité', 'plans', 'CCTP', 'ZIP'] },

  // ── État des lieux ────────────────────────────────────────────────────────
  { titre: 'État des lieux', lieu: 'Phase Étude', module: 'etat-des-lieux', periode: 'etude', motsCles: ['existant', 'relevé', 'pièces', 'EDL'] },
  { titre: 'Importer les plans de l’existant', lieu: 'État des lieux', module: 'etat-des-lieux', ouvrir: 'import-edl', exige: 'modifier', periode: 'etude', motsCles: ['DXF', 'DWG', 'plans', 'importer', 'existant'] },
  { titre: 'Démarrer la visite d’état des lieux', lieu: 'État des lieux', module: 'etat-des-lieux', params: { visite: '1' }, exige: 'modifier', periode: 'etude', motsCles: ['visite', 'enregistrer', 'micro', 'reprendre'] },
  { titre: 'Liste des pièces à valider', lieu: 'État des lieux', module: 'etat-des-lieux', params: { vue: 'liste' }, periode: 'etude', motsCles: ['relecture', 'valider', 'pièces', 'analyse'] },
  { titre: 'Exporter l’état des lieux (DXF, PDF, Word)', lieu: 'État des lieux', module: 'etat-des-lieux', ouvrir: 'export-edl', periode: 'etude', motsCles: ['export', 'DXF', 'PDF', 'Word', 'rapport', 'planches', 'ArchiCAD'] },
  { titre: 'Symboles de l’état des lieux', lieu: 'État des lieux', module: 'etat-des-lieux', ouvrir: 'symboles', periode: 'etude', motsCles: ['symboles', 'légende', 'catalogue', 'prises', 'interrupteur'] },

  // ── To-do list ────────────────────────────────────────────────────────────
  { titre: 'To-do list — à faire', lieu: 'To-do list', module: 'todo', params: { onglet: 'quotidien' }, motsCles: ['tâches', 'à faire', 'quotidien', 'retard'] },
  { titre: 'To-do list — mission', lieu: 'To-do list', module: 'todo', params: { onglet: 'mission' }, motsCles: ['mission', 'phases', 'cocher', 'engagement', 'AOR'] },
  { titre: 'To-do list — contenu des plans', lieu: 'To-do list', module: 'todo', params: { onglet: 'plans' }, motsCles: ['contenu des plans', 'indice', 'cartouche'] },
  { titre: 'Liste type de l’agence (to-do)', lieu: 'To-do list › Mission', module: 'todo', params: { onglet: 'mission' }, ouvrir: 'liste-type', exige: 'modifier', motsCles: ['liste type', 'modèle', 'to-do', 'mission'] },

  // ── Entreprises & Lots ────────────────────────────────────────────────────
  { titre: LOTS, lieu: 'Phase Chantier', module: 'lots-entreprises', periode: 'chantier', motsCles: ['lots', 'entreprises', 'attributaires'] },
  { titre: 'TVA d’un lot', lieu: `${LOTS} › Marché du lot`, module: 'lots-entreprises', ouvrir: 'marche-lot', champ: 'tva-lot', exige: 'modifier', periode: 'chantier', motsCles: ['taux', 'TVA', 'TTC', 'taxe'] },
  { titre: 'Marché d’un lot', lieu: `${LOTS} › Marché du lot`, module: 'lots-entreprises', ouvrir: 'marche-lot', champ: 'montant-lot', exige: 'modifier', periode: 'chantier', motsCles: ['marché', 'montant', 'HT', 'notification', 'observations'] },
  { titre: 'Retenue de garantie ou caution d’un lot', lieu: `${LOTS} › Marché du lot`, module: 'lots-entreprises', ouvrir: 'marche-lot', champ: 'garantie-lot', exige: 'modifier', periode: 'chantier', motsCles: ['retenue', 'garantie', 'caution', 'bancaire', '5 %'] },
  { titre: 'Entreprise attributaire d’un lot', lieu: LOTS, module: 'lots-entreprises', ouvrir: 'entreprise-lot', exige: 'modifier', periode: 'chantier', motsCles: ['entreprise', 'attribuer', 'changer', 'représentant', 'interlocuteur'] },
  { titre: 'Nom, numéro et couleur d’un lot', lieu: LOTS, module: 'lots-entreprises', ouvrir: 'lot', exige: 'modifier', periode: 'chantier', motsCles: ['renommer', 'numéro', 'couleur', 'lot'] },
  { titre: 'Nouveau lot', lieu: LOTS, module: 'lots-entreprises', ouvrir: 'nouveau-lot', exige: 'modifier', periode: 'chantier', motsCles: ['ajouter', 'créer', 'lot'] },
  { titre: 'Sous-traitants d’un lot', lieu: LOTS, module: 'lots-entreprises', ouvrir: 'sous-traitants', exige: 'modifier', periode: 'chantier', motsCles: ['sous-traitant', 'sous-traitance', 'paiement direct', 'DC4'] },

  // ── Visites de chantier ───────────────────────────────────────────────────
  { titre: VISITES, lieu: 'Phase Chantier', module: 'comptes-rendus', periode: 'chantier', exterieur: true, motsCles: ['CR', 'comptes rendus', 'réunion', 'visite'] },
  { titre: 'Généralités des comptes rendus', lieu: VISITES, module: 'comptes-rendus', ouvrir: 'generalites', exige: 'modifier', periode: 'chantier', motsCles: ['généralités', 'parties I à V', 'CR', 'préambule'] },
  { titre: 'Interlocuteurs des visites', lieu: VISITES, module: 'comptes-rendus', ouvrir: 'interlocuteurs-cr', exige: 'modifier', periode: 'chantier', motsCles: ['contacts', 'intervenants', 'MOA', 'BET', 'diffusion'] },
  visite('Présences de la visite', 'presences', ['présents', 'absents', 'excusés', 'pointage', 'convoqués']),
  visite('Prochaine visite et convocations', 'organisation', ['prochaine réunion', 'date', 'heure', 'convocation', 'convoquer']),
  visite('Avancement des lots', 'avancement', ['avancement', 'pourcentage', '%', 'planning']),
  visite('Vie du chantier', 'vie', ['photos', 'suivi photographique', 'avancement général']),
  visite('Remarques de la visite', 'remarques', ['remarques', 'observations', 'points', 'réserves']),
  visite('Plans de la visite', 'plans', ['plans', 'pastilles', 'annotations']),
  visite('Exporter et diffuser le compte rendu', 'export', ['PDF', 'export', 'diffusion', 'envoyer', 'Outlook', 'e-mail', 'émettre'], { exterieur: false }),
  visite('Enregistrements de la réunion', 'enregistrements', ['enregistrement', 'audio', 'transcription', 'dictaphone', 'robot', 'IA'], { exterieur: false }),
  visite('Guide de rédaction de l’IA', 'enregistrements', ['IA', 'Claude', 'style', 'rédaction', 'consignes', 'guide'], { exterieur: false, exige: 'modifier', params: { vue: 'enregistrements', ensuite: 'guide-ia' } }),

  // ── Documents ─────────────────────────────────────────────────────────────
  { titre: 'Documents', lieu: 'Phase Chantier', module: 'documents', periode: 'chantier', motsCles: ['documents', 'fichiers', 'fiches produits', 'attestations', 'drive'] },
  { titre: 'Plans de l’affaire', lieu: 'Documents › Plans', module: 'documents', params: { dossier: 'plans' }, periode: 'chantier', motsCles: ['plans', 'indice', 'version', 'importer des plans'] },
  { titre: 'Nouveau dossier de documents', lieu: 'Documents', module: 'documents', ouvrir: 'nouveau-dossier', exige: 'modifier', periode: 'chantier', motsCles: ['dossier', 'ranger', 'créer'] },

  // ── OPR ───────────────────────────────────────────────────────────────────
  { titre: 'OPR — visites', lieu: 'OPR', module: 'opr', periode: 'chantier', motsCles: ['OPR', 'opérations préalables', 'réception', 'levée'] },
  { titre: 'Nouvelle OPR', lieu: 'OPR', module: 'opr', ouvrir: 'nouvelle-opr', exige: 'modifier', periode: 'chantier', motsCles: ['opérations préalables', 'réception', 'créer'] },
  { titre: 'Suivi des réserves', lieu: 'OPR', module: 'opr', params: { onglet: 'suivi' }, periode: 'chantier', motsCles: ['réserves', 'levée', 'suivi'] },
  { titre: 'Réception, réserves, DOE', lieu: 'OPR', module: 'opr', params: { onglet: 'fin' }, periode: 'chantier', motsCles: ['réception', 'PV', 'DOE', 'levée des réserves', 'fin de chantier'] },

  // ── Planning chantier ─────────────────────────────────────────────────────
  { titre: PL_CHANTIER, lieu: 'Phase Chantier', module: 'planning-chantier', periode: 'chantier', motsCles: ['planning', 'gantt', 'tâches'] },
  { titre: 'Nouvelle tâche du planning', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'nouvelle-tache', exige: 'modifier', periode: 'chantier', motsCles: ['ajouter', 'tâche', 'barre'] },
  { titre: 'Périodes bloquées et congés', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'periodes', exige: 'modifier', periode: 'chantier', motsCles: ['congés', 'vacances', 'fermeture', 'intempéries', 'bloquées', 'jours fériés'] },
  { titre: 'Échéances du planning chantier', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'echeances', exige: 'modifier', periode: 'chantier', motsCles: ['échéance', 'jalon', 'date', 'Notion', 'facturer'] },
  { titre: 'Décaler tout le planning', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'decaler', exige: 'modifier', periode: 'chantier', motsCles: ['décaler', 'reporter', 'retard', 'démarrage', 'avancer'] },
  { titre: 'Importer un planning d’une autre affaire', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'import-planning', exige: 'modifier', periode: 'chantier', motsCles: ['importer', 'reprendre', 'copier', 'modèle'] },
  { titre: 'Exporter le planning chantier en PDF', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'export-pdf', periode: 'chantier', motsCles: ['export', 'PDF', 'imprimer', 'A3', 'résumé'] },
  { titre: 'Options d’affichage du planning chantier', lieu: PL_CHANTIER, module: 'planning-chantier', ouvrir: 'affichage', periode: 'chantier', motsCles: ['affichage', 'résumé', 'ligne d’avancement', 'zoom', 'options', 'grouper'] },
  { titre: 'Couleurs des lots du planning', lieu: `${PL_CHANTIER} › Affichage`, module: 'planning-chantier', ouvrir: 'couleurs-lots', exige: 'modifier', periode: 'chantier', motsCles: ['couleur', 'lot', 'palette'] },
  { titre: 'Zones du planning', lieu: `${PL_CHANTIER} › Affichage`, module: 'planning-chantier', ouvrir: 'zones', exige: 'modifier', periode: 'chantier', motsCles: ['zones', 'bâtiments', 'secteurs', 'étages'] },

  // ── Suivi financier du chantier ───────────────────────────────────────────
  { titre: FIN_CHANTIER, lieu: 'Phase Chantier', module: 'financier-chantier', periode: 'chantier', motsCles: ['marchés', 'travaux supplémentaires', 'plus-values', 'moins-values', 'argent'] },
  { titre: 'Marge admissible des plus-values', lieu: FIN_CHANTIER, module: 'financier-chantier', ouvrir: 'marge', exige: 'fiche', periode: 'chantier', motsCles: ['marge', '15 %', 'préfecture', 'commission', 'plus-values', 'seuil'] },
  { titre: 'Ajouter un travail supplémentaire', lieu: FIN_CHANTIER, module: 'financier-chantier', ouvrir: 'ligne-financiere', exige: 'modifier', periode: 'chantier', motsCles: ['plus-value', 'moins-value', 'aléas', 'devis', 'avenant', 'ligne'] },
  { titre: 'Nouvelle fiche de travaux modificatifs', lieu: FIN_CHANTIER, module: 'financier-chantier', params: { ftm: 'nouvelle' }, exige: 'modifier', periode: 'chantier', motsCles: ['FTM', 'travaux modificatifs', 'fiche'] },
  { titre: 'Situations de travaux', lieu: FIN_CHANTIER, module: 'financier-chantier', params: { onglet: 'situations' }, periode: 'chantier', motsCles: ['situations', 'factures', 'facturé', 'avance', 'cumul'] },
  { titre: 'Ajouter une situation de travaux', lieu: `${FIN_CHANTIER} › Situations`, module: 'financier-chantier', params: { onglet: 'situations' }, ouvrir: 'situation', exige: 'modifier', periode: 'chantier', motsCles: ['situation', 'facture', 'nouvelle'] },
  { titre: 'Fin de chantier (DGD, retenue à libérer)', lieu: FIN_CHANTIER, module: 'financier-chantier', params: { onglet: 'fin' }, periode: 'chantier', motsCles: ['DGD', 'décompte', 'solde', 'retenue', 'fin de chantier'] },
  { titre: 'Exporter le suivi financier en PDF', lieu: FIN_CHANTIER, module: 'financier-chantier', ouvrir: 'export-pdf', periode: 'chantier', motsCles: ['export', 'PDF', 'imprimer', 'tableau'] },
]
