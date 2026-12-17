# Suivi des facturations — conception

Demande de l'agence (2026-12-17). Le personnel administratif doit savoir, pour
toutes les affaires, quand une facture peut partir : à l'issue d'un rendu
d'études ou d'une réception de chantier. Il veut un calendrier de ces
échéances et une notification le jour prévu.

## Décisions de l'agence

- **Une case sur les échéances** des deux plannings (étude et chantier) :
  « Lancer une facturation à l'issue de cette échéance ». Seules les
  échéances cochées entrent dans le suivi. Pas de lien avec la date de
  réception des OPR.
- **Une 6ᵉ bulle sur l'accueil, « Facturation »**, bleu canard `#2F6F73`.
  Elle est visible du statut « Administratif », des associés et de
  l'administrateur.
- **Statut « Administratif »** coché par un associé (ou l'administrateur)
  sur la page « Associés et accès » de la gestion d'agence.
- **Suivi** : trois états, « À facturer » (le jour venu, en rouge),
  « Facturée » (date, n°, montant HT, facultatifs) et « Ne pas facturer ».
  La cloche ne compte que les « À facturer ».
- **Notifications** dans l'appli (cloche, bulle) et **sur l'appareil**
  (notification web de la PWA). Chacun les active sur ses propres appareils.

## Données (migration 091)

- `planning_jalons.a_facturer`, `planning_etude_jalons.a_facturer`
  (booléens, faux par défaut). Le déclencheur `jalons_modifie_le` (071)
  ignore un changement de cette seule case : sinon, cocher après un
  déplacement fait dans Notion ramènerait l'ancienne date de l'app.
- `profiles.est_administratif`, `est_administratif()`,
  `acces_facturation()` (= administratif ou `acces_gestion()`),
  `designer_administratif(compte, valeur)` réservé à `acces_gestion()`. Un
  verrou par déclencheur empêche de se donner le statut soi-même.
- `facturation_suivi` : une ligne par échéance traitée, `unique(origine,
  jalon_id)`, avec la copie du libellé et de la date (l'historique survit à
  une case décochée ou une échéance supprimée). Sans clé étrangère vers les
  jalons. Pas de règle restrictive `peut_modifier_affaire` : c'est
  l'administration qui écrit, et elle n'est collaboratrice d'aucune affaire.
- `facturation_abonnements` : les appareils abonnés (`endpoint` unique,
  repris au compte courant par `abonner_facturation`).
- `facturation_notifications` : `(origine, jalon_id, date_prevue)` déjà
  notifiés. Une échéance déplacée est notifiée de nouveau à sa nouvelle
  date.

## Règles (`src/facturation/facturationLogique.js`, testé)

- **Jour prévu** : la date au chantier, le **vendredi** de la semaine ISO à
  l'étude, comme dans le calendrier des rendus.
- **État** : le suivi décide (facturée, ne pas facturer). Sans suivi, une
  échéance est « à facturer » dès son jour prévu, « à venir » avant.
- **À notifier** : à facturer, jour prévu entre aujourd'hui et 7 jours plus
  tôt (rattrapage d'une tâche sautée), pas déjà notifiée à ce jour, pas hors
  planning.
- **Messages** : une notification par échéance, une seule groupée au-delà de
  trois.

## Notifications sur l'appareil

- `public/push-sw.js`, chargé par Workbox (`importScripts`), affiche la
  notification. Un appui ouvre `/facturation?echeance=<clé>`, qui ouvre la
  fiche de l'échéance.
- `src/facturation/notificationsPush.js` : abonnement (dans le geste, comme
  Safari l'exige), désabonnement et essai. Sur iPhone / iPad, l'app doit
  être ajoutée à l'écran d'accueil.
- `api/facturations-du-jour.js` :
  - **tâche Vercel quotidienne**, 6 h UTC (`crons`), protégée par
    `CRON_SECRET`. Elle lit avec la clé de service, envoie par `web-push`,
    retire les abonnements périmés (404 / 410) et ne note une échéance
    notifiée que si au moins un appareil l'a reçue ;
  - **essai** (`POST ?essai=1`, jeton de l'utilisateur) : une notification
    sur ses propres appareils.
- Variables Vercel : `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`.

## Écrans

- Plannings : la pastille « Facturer ? / À facturer » sur chaque ligne de la
  fenêtre des échéances (enregistrée tout de suite), la case dans
  l'ajout, et le € sur l'étiquette du planning. La case figure aussi dans la
  fenêtre d'échéance du calendrier des rendus.
- `/facturation` (`FacturationPage`) :
  - calendrier du mois, avec les ronds de l'équipe ;
  - listes « À facturer », « À venir · 60 jours » et « Traitées » ;
  - bloc « Notifications sur cet appareil » ;
  - fiche d'une échéance (`ModaleFacturation`).
- Cloche du bandeau (`useCompteFacturation`) : le nombre à facturer ; elle
  mène au module. La bulle d'accueil l'annonce aussi.
- Sans la 091 : plannings sans la case, module qui dit de passer la
  migration, page Associés sans la colonne « Administratif ».
