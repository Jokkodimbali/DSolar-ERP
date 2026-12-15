# DSolar-ERP — Frontend

Application Angular 21, TypeScript 5.9 strict, composants standalone, routes chargées à la demande, RxJS et signals, formulaires réactifs typés. Interface en français, sans données fictives et sans logique financière dupliquée : le backend NestJS reste l'autorité des droits, des transitions et des calculs.

## Démarrage

Node.js 22.12+ (branche 22), npm 11.6.2 (`npm install --global npm@11.6.2` si nécessaire). Depuis `frontend/` :

```bash
npm ci
npm start        # http://localhost:4200
```

Le proxy de développement ([proxy.conf.json](proxy.conf.json)) relaie `/api` vers `http://localhost:3000`. Démarrer le backend séparément avec sa base de développement. Aucun secret, URL PostgreSQL ou clé JWT n'est présent dans le navigateur.

## Structure

```text
src/app/
├── core/api/          # préfixe /api/v1, erreurs, intercepteurs (jeton, position, toasts, cache de pages)
├── core/routing/      # réutilisation des pages détachées
├── layout/            # shell responsive : menu latéral, en-tête, recherche globale, notifications
├── shared/ui/         # composants et directives réutilisables (voir docs/design-system.md)
└── features/          # un dossier par domaine : domain/ · infrastructure/ · presentation/
```

Domaines : `auth`, `dashboard`, `sales`, `products`, `inventory`, `procurement`, `stores`, `treasury`, `expenses`, `accounting`, `audit`, `notifications`, `search`, `settings`, `users`. Dans chaque domaine, `domain/` porte les contrats et règles pures, `infrastructure/` les adaptateurs HTTP, `presentation/` les pages et composants. Les réponses de l'API sont validées à l'exécution depuis `unknown`. Les montants restent des chaînes décimales.

## Écrans et routes

| Route                                                                            | Contenu                                                                             | Accès (permission)                                                   |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `/connexion`                                                                     | Connexion                                                                           | visiteur                                                             |
| `/`                                                                              | Accueil                                                                             | session                                                              |
| `/tableau-de-bord` (+ `/activite`)                                               | Indicateurs, graphique mensuel, activité récente                                    | `sales.read` ou `users.manage`                                       |
| `/ventes`                                                                        | Commandes, devis (proformas), factures, avoirs, règlements, clients, nouvelle vente | `sales.read` ; création : permissions de vente, produits et magasins |
| `/produits`                                                                      | Catalogue complet                                                                   | `products.read`                                                      |
| `/materiel-solaire`, `/materiel-agricole`, `/materiel-plomberie`, `/electricite` | Une section par famille de produits, avec ses champs techniques                     | `products.read`                                                      |
| `/approvisionnements`                                                            | Fournisseurs, commandes d'achat, réceptions, retours                                | `inventory.manage` ; retours : `users.manage` ou `inventory.manage`  |
| `/magasins`                                                                      | Magasins                                                                            | `stores.read`                                                        |
| `/stocks`                                                                        | Stocks, transferts, inventaires, alertes                                            | `stores.read` ou `inventory.read`                                    |
| `/comptabilite`                                                                  | Espace comptable, TVA mensuelle, trésorerie, dépenses                               | `users.manage` ; trésorerie et dépenses : aussi `sales.read`         |
| `/notifications`, `/audit`                                                       | Notifications, journal d'audit                                                      | selon les permissions                                                |
| `/parametres`                                                                    | Entreprise, logo, cachet, signature                                                 | administration                                                       |
| `/utilisateurs`, `/utilisateurs/mon-compte`                                      | Comptes et accès ; mon compte                                                       | `users.manage` ; mon compte : session                                |

Les gardes ([auth.guards.ts](src/app/features/auth/application/auth.guards.ts)) améliorent l'expérience mais ne remplacent jamais les contrôles du backend. Le menu n'affiche que les rubriques autorisées pour la session. Anciennes adresses redirigées : `/banque`, `/gestion-financiere/*`, `/tresorerie`, `/depenses`, `/mon-compte`.

### Page de vente

La page `/ventes/nouvelle` compose un devis en deux étapes. Le catalogue affiche les noms de produits en entier, rangés par section, avec des boutons **Tous / Solaire / Agricole / Plomberie / Électricité** pour filtrer côté serveur ; la recherche s'applique à la section choisie et les articles déjà ajoutés restent dans le devis. Les prix, la TVA et les magasins sont repris automatiquement du catalogue : le vendeur ne peut pas baisser un prix. Seul l'administrateur saisit la ligne « Installation » (sans TVA).

## Session et sécurité

- La connexion utilise les routes `/auth/browser/*`. Le jeton de renouvellement est un cookie `dsolar_refresh` (HttpOnly, SameSite=Strict, 7 jours, requêtes marquées par l'en-tête `X-DSolar-Browser`) que le JavaScript ne lit jamais. Le jeton d'accès reste uniquement en mémoire ; un rechargement de page le reconstitue par un renouvellement silencieux tant que le cookie est valide.
- Le renouvellement est mutualisé pour éviter la révocation concurrente des refresh tokens. Les lectures sont rejouées au plus une fois après un 401 ; aucune mutation n'est rejouée automatiquement.
- Les requêtes authentifiées sont limitées au préfixe relatif `/api/v1`.
- Pour tracer les actions, l'application envoie la position du navigateur (en-tête `X-Client-Position`, si l'utilisateur l'autorise) ; le backend la stocke dans le journal d'audit.
- Les mutations réussies vident le cache des pages détachées pour ne jamais afficher de données périmées.

## Qualité

```bash
npm run typecheck && npm run lint && npm run format:check && npm test && npm run build
# ou, en une fois :
npm run check
```

ESLint n'accepte aucun avertissement ; `npm run lint:fix` et `npm run format` corrigent avant un commit. Les tests utilisent Vitest (`npm test` lance `vitest run`). Le workflow [validation.yml](../.github/workflows/validation.yml) rejoue ces contrôles et un job d'intégration confronte les contrats d'authentification du frontend au véritable NestJS sur un PostgreSQL éphémère. Une recette navigateur complète reste nécessaire avant une mise en production : la compilation et les tests ne la remplacent pas.

## Déploiement

Vercel construit directement Angular : `frontend/` comme répertoire racine, Node.js 22, `npm run build`, sortie `dist/dsolar-erp/browser`. [vercel.json](vercel.json) relaie `/api/*` vers le service Render, renvoie les routes Angular vers `index.html` et définit la politique de sécurité du contenu. Régler dans Render `CORS_ORIGINS` sur l'origine HTTPS Vercel. Le [Dockerfile](Dockerfile) sert à exécuter la version statique derrière Nginx hors Vercel.

## Charte

Voir [docs/design-system.md](docs/design-system.md). Palette framboise, bleu nuit, blanc et beige clair, sans dégradé ; le logo officiel est `public/d-solar-and-agri.svg`.

Références backend : [intégration frontend](../backend/docs/05-integration-frontend.md) et [Swagger](../backend/docs/07-swagger.md).
