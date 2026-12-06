# Suivi financier du chantier : situations, garantie, sous-traitants, DGD — et fin de chantier dans l'OPR

Demande de l'agence (2026-12-06) : reprendre dans l'app les colonnes du
tableau Excel de suivi financier qu'elle tient à la main (gardé hors dépôt :
le dépôt est public, aucun nom d'entreprise ni montant réel ici).

## Décisions de l'agence

1. **Situations de travaux** : autant que nécessaire, ajoutées **une à une**
   (pas de colonnes vides au départ). Montant HT de chaque situation par lot ;
   cumul, % d'avancement et reste à facturer calculés. À côté : l'avancement
   du lot lu dans le planning chantier (`avancementParLot`), pour voir l'écart
   entre l'argent facturé et le chantier.
2. **Garantie** : par lot, « Retenue de garantie » (5 %, du TTC de chaque
   situation), « Caution bancaire » ou « Aucune ». Une situation peut être
   marquée « sans retenue » pour un lot (le tableau d'origine en a deux).
3. **TVA par lot** : réglée dans « Entreprises et lots », avec la fiche du
   marché ; vide = le taux de l'affaire.
4. **Sous-traitants** : plusieurs par lot, choisis dans le carnet d'adresses
   (ou nom libre), montant sous-traité, montant facturé cumulé, prestations,
   case « paiement direct ». Gérés dans « Entreprises et lots », montrés dans
   le suivi financier.
5. **Travaux supplémentaires** : trois champs de plus — n° d'avenant, date du
   devis, commentaire.
6. **DGD** : par lot, montant HT, reçu le, transmis le ; l'app calcule le
   solde (DGD − situations) et la retenue à libérer.
7. **Réception, levée des réserves, DOE** : dans le **module OPR**, un tableau
   par lot (dates d'envoi, de retour, de diffusion des PV ; DOE remis le,
   nombre et support, diffusé au MOA). Les dates connues par les PV de l'OPR
   s'affichent d'office (calculées, jamais stockées) ; le reste se saisit.
8. **Présentation** : trois onglets dans le suivi financier — « Marchés et
   travaux supplémentaires » (l'écran actuel), « Situations », « Fin de
   chantier ». **Export Excel** reprenant la mise en page du tableau de
   l'agence.
9. **Reprise** des données de l'affaire d'origine du tableau dans la base.

## Données (migration 086)

- `lot_entreprises` : `taux_tva` (null = affaire), `garantie`
  (`retenue` | `caution` | `aucune`, défaut `retenue`), `retenue_pct`
  (défaut 5), `dgd_montant_ht`, `dgd_recu_le`, `dgd_transmis_le`.
- `lignes_financieres` : `numero_avenant`, `date_devis`, `commentaire`.
- `situations` (une colonne du tableau : affaire, numéro, date facultative ;
  `unique(affaire_id, numero)`) et `situations_lots` (situation × lot :
  `montant_ht`, `sans_retenue`).
- `sous_traitants` (affaire, lot, `entreprise_id` facultatif, `nom`,
  `montant_ht`, `facture_cumule_ht`, `prestations`, `paiement_direct`).
- `fin_chantier_lots` (affaire, lot, unique) : réception, levée et DOE.
- Nouvelles tables : droits d'API (`authenticated`, `service_role`), agence
  seule (`est_agence()`), écriture restrictive `peut_modifier_affaire` (comme
  la 061). Sans la migration, le module marche comme avant.

## Calculs (purs, testés)

`financier/situationsLogique.js` : taux du lot, marché actualisé (base +
travaux supplémentaires non refusés, comme le tableau actuel), cumul des
situations, %, reste, retenue par situation et totale, retenue attendue sur
le marché, solde du DGD. `opr/finChantierLogique.js` : dates déduites des PV.
`financier/exportFinancierExcel.js` : feuille au format de l'agence.
