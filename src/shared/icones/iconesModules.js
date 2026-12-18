// Noms d'icônes du manifeste (lucide) → dessins de l'agence. Commun à la page
// de l'affaire (colonne, tuiles, titres) et aux résultats de la recherche du
// bandeau : un module a partout la même icône.

import {
  IconeEtatDesLieux, IconePlanningEtude, IconeFinancierEtude, IconeTodo, IconeEntreprisesLots,
  IconeVisitesChantier, IconeOpr, IconeFtm, IconePlanningChantier, IconeFinancierChantier,
  IconeDocuments, IconePlans,
} from './IconesAffaire'

export const ICONES_MODULES = {
  ScanLine: IconeEtatDesLieux,
  Calendar: IconePlanningEtude,
  BarChart2: IconeFinancierEtude,
  CheckSquare: IconeTodo,
  Building2: IconeEntreprisesLots,
  ClipboardList: IconeVisitesChantier,
  ClipboardCheck: IconeOpr,
  FilePen: IconeFtm,
  CalendarRange: IconePlanningChantier,
  TrendingUp: IconeFinancierChantier,
  FileText: IconeDocuments,
  Map: IconePlans,
}
