# Recherche des réglages dans le bandeau du haut

Demande de l'agence (2026-12-18) : une barre de recherche dans la barre du
haut, au portail et dans les affaires, qui trouve les endroits de l'app où
l'on règle quelque chose et ouvre directement la fenêtre. Exemple : « TVA »
propose la TVA de l'affaire (fiche) et la TVA d'un lot (marché du lot).

## Choix de l'agence

- **Réglages et fenêtres seulement** : pas les données (affaires, contacts,
  visites) par leur nom.
- **Au portail, rien qui concerne une affaire** : les réglages d'une affaire
  ne se cherchent qu'une fois dans l'affaire. Le portail propose « Nouvelle
  affaire » et les autres parties de l'app selon les accès.
- **Portail et affaires** seulement (pas le carnet, les outils, la gestion).

## Fonctionnement

- Barre au centre du bandeau, ⌘K / Ctrl+K, ↑ ↓ Entrée Échap ; menu
  déroulant (se ferme au clic à côté).
- Catalogue unique (`src/shared/recherche/catalogue.js`) : titre, lieu,
  synonymes, module, code de fenêtre, champ à mettre en évidence,
  paramètres d'adresse, droits exigés, période.
- Tri : titre qui commence par le mot tapé, puis mot du titre, puis titre
  qui le contient, puis synonymes ; à égalité, la période en cours de
  l'affaire (étude ou chantier) d'abord.
- Droits : sans droit, l'entrée reste visible en gris avec la raison
  (lecture seule, réservé au responsable). Un intervenant extérieur ne voit
  que les visites.
- Ouverture : adresse `?ouvrir=<code>&champ=<repère>`, lue par la page qui
  tient la fenêtre (`useOuvertureRecherche`), retirée une fois traitée ; le
  champ est cerné et reçoit le curseur.
- Cas particuliers : un réglage d'un lot demande « Quel lot ? » ; une page
  d'une visite ouvre la visite en cours (à défaut la dernière).

## Garde-fous

- Logique pure testée (`tests/recherche-app.test.js`).
- Le test lit les sources : chaque code du catalogue doit avoir un
  gestionnaire, sinon il échoue.
- Aucune migration, aucun appel payant.
