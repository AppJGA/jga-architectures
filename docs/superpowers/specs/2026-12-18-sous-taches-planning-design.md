# Sous-tâches du planning de chantier — conception

Demande d'un collaborateur (2026-12-18) : sur un planning traité par zone,
détailler une zone en découpant chaque barre en sous-tâches, dans une vue
à part, le planning général restant cohérent avec ce détail.

Décisions de l'agence (questions du 2026-12-18) :

1. **Enveloppe** : une tâche détaillée commence avec sa première sous-tâche
   et finit avec sa dernière ; son avancement est la moyenne de celui de ses
   sous-tâches, pondérée par leur durée. La déplacer déplace ses sous-tâches
   (même écart en jours ouvrés) ; elle ne s'étire plus à la main et son
   avancement ne se saisit plus.
2. **Vue « Détail » à part** : bouton sur l'en-tête d'une zone (planning
   groupé par zone) ou d'un lot (groupé par lot) ; même éditeur, réduit à
   cette zone ou ce lot, sous-tâches en retrait sous leur tâche. Le planning
   général ne montre que les tâches, une barre détaillée y porte un repère.
3. **Visites** : le pointage d'avancement (compte rendu, mode Visite) déplie
   une tâche détaillée ; on pointe ses sous-tâches, celui de la tâche s'en
   déduit.
4. **Liens entre sous-tâches** : même geste que les tâches ; un retard se
   propage, allonge la tâche mère, puis décale les tâches liées à elle.

Limite de la première version : on détaille une **tâche**, pas un segment
(une seule affaire utilise des segments zonés ; ils restent affichés).

## Données (migration 093)

- `planning.parent_id bigint references planning(id) on delete cascade` :
  une sous-tâche est une ligne du planning. Un seul niveau (déclencheur :
  pas de mère qui soit elle-même sous-tâche, pas de sous-tâche sous une
  tâche qui en est une).
- La mère garde **ses dates et son avancement en base**, tenus à jour : les
  dates par l'éditeur (seul endroit qui les change), l'avancement par un
  déclencheur (`planning_avancement_mere`) à chaque écriture d'une
  sous-tâche — un pointage de visite, même envoyé plus tard par la file hors
  ligne, met donc la mère à jour sans code de plus.
- Lecteurs du planning (tableau de bord, suivi financier, comptes rendus,
  exports) : **les sous-tâches sont écartées** (`parent_id` non nul) ; ils
  lisent la mère comme avant. Lectures en `*` pour récupérer la colonne
  quand la base l'a ; sans la 093, `parent_id` est absent et rien ne change.

## Calculs (`sousTaches.js`, pur, testé)

Enveloppe, avancement de la mère, écart en jours ouvrés, lignes de la vue
Détail, place d'une nouvelle sous-tâche, lignes à pointer en visite.

## Propagation

`propagateAllDependencies` connaît la hiérarchie : une sous-tâche décalée
recalcule l'enveloppe de sa mère (début **et durée** dans la cascade), une
mère décalée par un lien ou par l'utilisateur décale ses sous-tâches du même
écart ouvré (`deplacerSousTaches`, faux pour un simple recalcul
d'enveloppe). Après un décalage du planning ou une fermeture modifiée, une
passe recale toutes les enveloppes.

## Écran

- Planning général : sous-tâches masquées ; barre détaillée avec un repère,
  sans « Allonger » ni poignées, avancement « calculé » dans la colonne.
- Vue Détail (`?detail=zone:<id>` ou `lot:<id>`) : bandeau « Détail · Zone »
  avec retour ; action « Sous-tâche » de la roue d'une tâche (la première
  reprend toute la tâche, les suivantes se placent après la dernière) ;
  fiche d'une sous-tâche sans lot ni zone (hérités de la mère).
- Supprimer une tâche détaillée supprime ses sous-tâches (confirmation qui
  le dit) ; supprimer la dernière sous-tâche rend une tâche ordinaire.
- Exports PDF / Excel depuis la vue Détail : la zone avec ses sous-tâches.
- Import d'un planning d'une autre affaire : les sous-tâches de la source ne
  sont pas reprises (on importe une trame ; le détail se refait sur place).
- Une tâche détaillée ne se lie pas à ses propres sous-tâches (message), ne se
  duplique pas ; une sous-tâche ne reçoit ni segment ni sous-tâche.
