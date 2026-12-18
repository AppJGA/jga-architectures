import { lazy } from 'react'

// `suitPhase` : module utile de l'esquisse à la réception (pièces écrites,
// to-do list). Déclaré une fois, il s'affiche sous la phase en cours de
// l'affaire seulement, étude ou chantier (`placerModulesSuiveurs`,
// affaire/phaseAffaire.js) : visible là où l'on travaille, jamais en double.

export const phases = [
  {
    id: 'etude',
    label: 'Phase Étude',
    color: '#E8602C',
    supabasePhases: ['esq', 'avp', 'pro', 'dce'],
    modules: [
      {
        id: 'planning-etude',
        label: "Planning d'étude",
        icon: 'Calendar',
        path: 'planning-etude',
        component: lazy(() => import('./etude/planning')),
        enabled: true,
        description: "Planification des phases et échéances d'étude",
      },
      {
        id: 'financier-etude',
        label: 'Suivi financier',
        icon: 'BarChart2',
        path: 'financier-etude',
        component: lazy(() => import('./etude/financier')),
        enabled: true,
        description: 'Honoraires, avenants, enveloppe prévisionnelle',
      },
      {
        id: 'pieces-ecrites',
        label: 'Pièces écrites',
        icon: 'FileText',
        path: 'pieces-ecrites',
        component: lazy(() => import('./etude/pieces-ecrites')),
        enabled: true,
        description: 'CCTP découpés en articles, cherchables au bureau et en visite',
        suitPhase: true,
      },
      {
        // Plans de l'existant, pièces repérées ; visite enregistrée et export
        // DXF aux lots suivants (docs/superpowers/specs/2026-11-17-etat-des-lieux-design.md)
        id: 'etat-des-lieux',
        label: 'État des lieux',
        icon: 'ScanLine',
        path: 'etat-des-lieux',
        component: lazy(() => import('./etude/etat-des-lieux')),
        enabled: true,
        description: 'Plans de l’existant, pièces repérées, visite enregistrée',
      },
      {
        id: 'todo',
        label: 'To-do list',
        icon: 'CheckSquare',
        path: 'todo',
        component: lazy(() => import('./etude/todo')),
        enabled: true,
        description: 'Mission phase par phase, tâches du quotidien, contenu des plans',
        suitPhase: true,
      },
    ],
  },
  {
    id: 'chantier',
    label: 'Phase Chantier',
    color: '#2A8A4E',
    supabasePhases: ['chantier'],
    modules: [
      {
        id: 'lots-entreprises',
        label: 'Entreprises & Lots',
        icon: 'Building2',
        path: 'lots-entreprises',
        component: lazy(() => import('./chantier/lots-entreprises')),
        enabled: true,
        layout: 'fullbleed',
        description: 'Lots du chantier et entreprises attributaires',
      },
      {
        id: 'comptes-rendus',
        label: 'Visites de chantier',
        icon: 'ClipboardList',
        path: 'comptes-rendus',
        component: lazy(() => import('./chantier/comptes-rendus')),
        enabled: true,
        description: 'Suivi des visites de chantier',
        // Seul module ouvert à un intervenant extérieur invité (migration 050)
        exterieur: true,
      },
      {
        // Les plans de l'affaire (ceux que les visites annotent) et tous les
        // autres documents, rangés dans des dossiers libres et consultés sur
        // la tablette en réunion, même sans réseau (migration 095)
        // Icône des plans : c'est surtout eux qu'on y range, et le module se
        // distingue ainsi des pièces écrites (demande de l'agence)
        id: 'documents',
        label: 'Documents',
        icon: 'Map',
        path: 'documents',
        component: lazy(() => import('./chantier/documents')),
        enabled: true,
        description: 'Plans et documents du projet, consultables en visite',
      },
      {
        // Ancienne adresse du module « Plans » : renvoie au dossier « Plans »
        id: 'plans',
        label: 'Plans',
        icon: 'Map',
        path: 'plans',
        component: lazy(() => import('./chantier/documents/RedirectionPlans')),
        enabled: true,
        horsMenu: true,
      },
      {
        id: 'opr',
        label: 'OPR',
        icon: 'ClipboardCheck',
        path: 'opr',
        component: lazy(() => import('./chantier/opr')),
        enabled: true,
        description: 'Opérations Préalables à la Réception',
      },
      {
        id: 'ftm',
        label: 'Fiches de travaux modificatifs',
        icon: 'FilePen',
        path: 'ftm',
        component: lazy(() => import('./chantier/ftm')),
        enabled: true,
        description: 'Travaux modificatifs en cours de chantier',
        // Les fiches vivent dans le suivi financier (une FTM, c'est toujours
        // de l'argent) : plus d'entrée au menu ni de tuile. L'adresse reste,
        // pour les anciens liens, et renvoie au suivi financier.
        horsMenu: true,
      },
      {
        id: 'planning-chantier',
        label: 'Planning chantier',
        icon: 'CalendarRange',
        path: 'planning-chantier',
        component: lazy(() => import('./chantier/planning')),
        enabled: true,
        layout: 'fullbleed',
        description: 'Diagramme de Gantt avec chemin critique',
      },
      {
        id: 'financier-chantier',
        label: 'Suivi financier',
        icon: 'TrendingUp',
        path: 'financier-chantier',
        component: lazy(() => import('./chantier/financier')),
        enabled: true,
        layout: 'fullbleed',
        description: 'Plus et moins-values, situations de travaux',
      },
    ],
  },
]

export function getAllModules() {
  return phases.flatMap(p => p.modules)
}

/**
 * Phases et modules visibles selon le type de compte. Un intervenant
 * extérieur ne voit que les modules marqués `exterieur`, et seulement sur les
 * affaires où il est invité — la base le lui impose de toute façon, l'écran ne
 * fait que ne pas montrer de portes fermées.
 */
export function phasesPour(estAgence = true) {
  return phases
    .map((p) => ({ ...p, modules: p.modules.filter((m) => !m.horsMenu && (estAgence || m.exterieur)) }))
    .filter((p) => p.modules.length > 0)
}
