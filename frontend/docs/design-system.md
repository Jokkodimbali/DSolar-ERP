# Design system DSolar ERP

Les composants Angular partagés résident dans `src/app/shared/ui`.
La palette, les espaces, la navigation et les boutons restent définis dans `src/styles.css`.
Les primitives communes des formulaires, tableaux et états sont dans `shared/ui/ui.css`.

- PageHeader : titre, contexte, description et actions projetées.
- Feedback : message explicite avec rôle accessible, succès ou erreur.
- StatusBadge : état binaire avec libellé textuel.
- Pagination : page contrôlée par le parent, aucun appel réseau interne.
- EmptyState : absence de données et actions projetées.
- Confirm : fenêtre de confirmation explicite, sans modifier directement les données.
- Modal, KpiCard, SectionTabs, UiIcon, Toast (service et sortie) : fenêtre, indicateur, onglets de section, pictogrammes et notifications éphémères.
- Pipes trimZeros (retire les zéros inutiles des montants et quantités), unitLabel (« PIECE » → « pièce ») et plural (accord au nombre) ; directives appTableLabels (tableaux en cartes sur téléphone), appDismissOutside, numeric-input, debounced-search et auto-filter-submit.
- Classes ui-field, ui-toolbar, ui-table et ui-actions : conventions communes.

Les composants ne connaissent ni les API, ni les autorisations, ni les règles métier.
Les pages orchestrent leurs services et adaptent leurs données.
Utiliser les mêmes composants pour chaque nouveau module.
Les formulaires restent typés via Reactive Forms ; les autorisations et validations métier restent contrôlées par le serveur.
Aucun dégradé. Toute couleur de statut doit être accompagnée d'un libellé.

## Règles communes à toutes les pages

- **Couleurs :** le vert sarcelle (`--brand-teal`) est réservé au bouton d'action principal ; le framboise (`--accent`) sert d'accent (surtitre, onglet actif), jamais de bouton principal, car il est trop proche du rouge des actions dangereuses. Les textes secondaires utilisent `--muted` (contraste WCAG AA).
- **En-tête :** un seul `app-page-header` et un seul `h1` par page ; les onglets de section sont au-dessus.
- **Onglets :** classe `.ui-tabs`, onglet actif `is-active`.
- **Filtres :** `.ui-toolbar`, avec les mots « Recherche », « Rechercher », « Réinitialiser » et « Actualiser ».
- **Listes :** le nombre de résultats est écrit au-dessus du tableau dans `.list-summary` ; la dernière colonne s'appelle « Actions » ; la pagination est `app-pagination`.
- **Téléphone :** les tableaux deviennent des cartes, chaque valeur précédée du titre de sa colonne (`appTableLabels` sur `main.page`).
- **Fenêtres :** une croix et, si elles modifient des données, l'action principale puis « Annuler », à droite.
- **Messages :** les confirmations et erreurs passagères s'affichent en bas à droite, au-dessus de la navigation mobile ; les informations liées à un formulaire restent dans la page.
- **Textes :** tout est en français, sans code technique. Le logiciel s'appelle « DSolar ERP », l'entreprise « D-Solar and Agri ». On écrit « Devis proforma », « Adresse e-mail », « Administrateur » et « Approvisionnements ».
- **Références de brouillon :** préfixe du document suivi de 12 caractères au plus (`CF-…`, `BR-…`, `TR-…`).
- Une erreur en bulle disparaît dès que l'on change de page ; les autres bulles restent.
- Un champ refusé affiche un message sous le champ ou en tête du formulaire, jamais un bouton grisé sans explication.
- Les identifiants techniques sont raccourcis à l'écran avec le pipe `shortRef`.

## Maquette officielle

La proposition UI/UX DSolar-ERP responsive fournie par le propriétaire du projet est la référence visuelle : navigation claire, fond blanc cassé, accent framboise, pictogrammes linéaires, cartes KPI, graphique et panneaux d'activité, navigation mobile basse. Pas de dégradés.

Les indicateurs sont uniquement ceux réellement retournés par les API. Les liens de navigation sont limités aux modules effectivement disponibles et autorisés. Le logo officiel, la recherche globale, les notifications et le raccourci Nouvelle vente sont intégrés au shell.

Le graphique de facturation présente les 12 mois de l'année sélectionnée depuis l'API monthly-revenue. La table conserve les montants exacts ; seules les proportions graphiques sont calculées côté interface, avec une arithmétique entière. Les montants négatifs restent distincts sous l'axe zéro.

## Navigation opérationnelle

La recherche globale interroge les cinq sources existantes autorisées par session : produits, magasins, clients, commandes, factures. Les résultats sont limités aux cinq premières lignes par catégorie et n'exposent que les libellés et références utiles. La recherche respecte les autorisations du serveur ; les liens de détail renvoient vers les écrans métier.

Le centre de notifications utilise GET /notifications et le flux SSE /notifications/stream avec le jeton Bearer en en-tête. Le flux est interrompu à la fermeture de session et reconnecté après interruption, sans persistance de jeton. La lecture individuelle et collective est enregistrée exclusivement par le backend.

Le logo officiel fourni est conservé sans altération dans public/d-solar-and-agri.svg. Le raccourci Nouvelle vente ouvre la création d'une proforma brouillon et respecte les permissions commerciales. Les prix et taux sont saisis explicitement ; les totaux et règles métier sont appliqués par NestJS. L'affectation de son propre compte à un magasin est possible avec confirmation et reconnexion obligatoire, conformément au backend.

## Contrôle de fidélité visuelle

La validation doit porter sur les captures réelles à 1440 × 900, 1024 × 768 et 390 × 844, avec contrôle du logo, de la grille KPI, de la disposition des quatre panneaux, des débordements horizontaux et des parcours fonctionnels. Les statistiques de période et la comparaison au mois précédent nécessitent encore des contrats backend dédiés. Les photos de produits, la navigation des modules non livrés et les liens de détail ne doivent pas être simulés.

## Synthèse mensuelle du tableau de bord

Le sélecteur mensuel pilote les indicateurs financiers et le graphique quotidien via GET /dashboard/period?month=AAAA-MM. La facturation est nette des avoirs émis, les encaissements nets des annulations enregistrées. Les commandes comptées sont créées dans le mois et encore confirmées ou livrées. Les dates sont en UTC (heure de Dakar). La comparaison porte sur le mois civil précédent complet, même si le mois sélectionné est en cours ; aucune variation n'est affichée lorsque sa base est nulle ou négative. Le stock et les listes d'activité récente restent des vues instantanées. Le rapport annuel reste accessible dans les rapports détaillés.

## Tableau de bord commercial

`/tableau-de-bord/commercial` reprend la structure et les styles du tableau de bord général (cartes d'indicateurs, graphique, panneaux). Le commercial y arrive directement et voit « Mon activité » ; l'administrateur y accède par l'onglet « Performances commerciales », avec le choix du commercial, le tableau de l'équipe et la fenêtre des objectifs. Sur téléphone, les tableaux deviennent des cartes, comme partout. Les fenêtres (objectifs, échéance, relance) réutilisent `app-modal`, `.panel.ui-confirm` et la rangée d'actions commune.

## Charte obligatoire pour chaque écran

Les pages métier réutilisent PageHeader, les panneaux .panel, les champs .ui-field, les tableaux .ui-table, les actions .primary/.secondary, les statuts textuels et EmptyState. Les tokens --ui-radius, --ui-control-radius, --ui-panel-border, --ui-panel-shadow et --ui-gap dans shared/ui/ui.css définissent la densité commune. Ne pas réintroduire de styles de boutons, titres ou tableaux propres à un module. La connexion reprend la palette claire et le logo officiel. Les pages d'accueil, compte, accès refusé, magasins, ventes, commandes, alertes et activité utilisent cette même base. Les variations spécifiques au graphique restent dans son module. Les contrôles d'accès et calculs restent inchangés. Les captures à 1440, 1024 et 390 pixels doivent couvrir les pages métier, pas uniquement le dashboard.

## Utilisateurs et menus déroulants

Le module Utilisateurs (permission users.manage) réutilise les primitives partagées. GET /users retourne explicitement status et roleCodes en plus de l'identité publique. La création et les modifications utilisent les DTO NestJS existants, avec les rôles ADMIN, MAGASINIER et COMMERCIAL. Un compte désactivé peut être réactivé (PATCH /users/:id/enable). La désactivation de son propre compte n'est pas proposée. Les droits, révocations de sessions et protections du dernier administrateur sont appliqués au serveur. Aucun secret de compte n'est exposé par la liste.

La directive appDismissOutside ferme les panneaux transitoires lors d'un clic extérieur ou d'Échap, avec restauration du focus sur le déclencheur pour Échap. Les déclencheurs externes explicitement déclarés sont exclus du clic extérieur de leur panneau. Les nouveaux menus doivent réutiliser cette directive ; les filtres natifs select conservent le comportement du navigateur.

## Catalogue des produits

La page Produits utilise les filtres et la pagination du serveur, les références réelles, les DTO du catalogue et le service média authentifié. Le SKU est immuable après création. Les montants sont transmis sous forme de chaînes décimales ; le serveur clôture les périodes tarifaires. Les seuls formats d'image acceptés sont PNG et JPEG, 2 Mio maximum. Les mutations sont réservées à products.manage. Les références disposent d'une liste et d'une modification de libellé. Les catégories sans enfant ni produit et les marques sans produit peuvent être supprimées avec confirmation. Les codes, la hiérarchie existante et les taux fiscaux sont conservés ; un changement de taux exige un nouveau régime. Aucun régime fiscal n'est supprimé.

## Sections de produits et page de vente

Le catalogue est réparti en quatre familles, chacune avec sa page et ses champs techniques : Solaire (`/materiel-solaire`), Agricole (`/materiel-agricole`), Plomberie (`/materiel-plomberie`) et Électricité (`/electricite`), en plus de la vue complète `/produits`. Les attributs propres à chaque famille sont stockés dans `Product.attributes`.

La page de vente (`/ventes/nouvelle`) range les produits par section, affiche leurs noms en entier et propose les boutons **Tous / Solaire / Agricole / Plomberie / Électricité** (composant de bascule `.document-section-filters`, `aria-pressed`). Le filtre est appliqué par le serveur (`family`) ; les articles déjà ajoutés restent dans le devis quand on change de section.

## Stocks — consultation, ajustements et journal

L'écran /stocks présente quatre compteurs de références (pas de somme de pièces et de mètres), le magasin actif autorisé, les quantités exactes retournées par NestJS, la recherche et une pagination d'affichage. Les ajustements conservent une clé UUID et une commande immuable pendant les tentatives de la même opération. Le journal /inventory/stores/:storeId/movements/search utilise une pagination serveur et inclut les mouvements des produits devenus inactifs. Les droits sont revérifiés côté serveur pour chaque consultation. Les transferts et inventaires physiques ont leurs propres pages (voir la section suivante).

## Transferts et inventaires physiques

Les pages /stocks/transferts et /stocks/inventaires partagent les en-têtes, panneaux, tableaux et confirmations. Les listes sont paginées par magasin et filtrées par le serveur. Les réceptions sont incrémentales et conservent leur clé d'opération pendant une tentative ; la validation et les transitions restent exclusivement sous contrôle de NestJS. Les comptages sont enregistrés ligne par ligne et la validation régularise les écarts en transaction.

## Renforcement de la gestion des stocks

Les cartes affichent des compteurs de références (endpoint summary) et le tableau principal applique la recherche, les filtres et la pagination via /stock/search. Un détail du produit recharge le solde individuel. L'historique des transferts reste consultable pour les magasins inactifs dans le périmètre déjà autorisé, sans droit supplémentaire de mutation. Les commandes d'ajustement et de réception sont conservées avant l'envoi dans sessionStorage, par acteur et par opération ; aucune réexécution automatique, aucun jeton d'authentification. La reprise est limitée au même onglet, y compris après actualisation. Un inventaire ouvert compare désormais la révision physique et le périmètre des produits ; une session ancienne sans révision doit être annulée et recréée. Les nouvelles contraintes SQL et les index nécessitent la migration 20261213_stock_integrity_revision.
