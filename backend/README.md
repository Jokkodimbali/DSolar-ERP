# DSolar-ERP — Backend

API interne NestJS / Prisma / PostgreSQL, réservée aux utilisateurs autorisés.

**[Documentation technique complète du backend](docs/README.md)** : architecture, modules, flux métier, sécurité, API, données, exploitation et tests.

## Démarrage local

Depuis ce dossier :

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:validate
npm run prisma:deploy      # applique les migrations sur la base locale
npm run bootstrap:admin    # crée le premier administrateur (voir docs/09-exploitation.md)
npm run start:dev
```

Sous PowerShell, remplacer `cp .env.example .env` par `Copy-Item .env.example .env`.
Configurer les variables d'environnement avec des secrets propres à l'environnement local.
Ne jamais utiliser la base de production pour les tests.

API : `http://localhost:3000/api/v1`.

La documentation Swagger est disponible sur `/documentation` uniquement si `NODE_ENV=development` et `ENABLE_SWAGGER=true`.

## Contrôles

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
node --test scripts/local-integration-database.test.cjs
```

Les tests PostgreSQL utilisent une base éphémère dédiée (voir les workflows `.github/workflows/ci.yml` et `validation.yml`).
Les migrations versionnées sont conservées dans `prisma/migrations/`.
Leur déplacement n'exige pas de régénération ni de réinitialisation de la base.

## Scripts utiles

| Commande                                                       | Rôle                                                                                                                    |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `npm run start:dev` / `npm run build` / `npm run start:prod`   | Développement avec rechargement, compilation, exécution de `dist/main.js`                                               |
| `npm test` / `npm run test:integration`                        | Tests unitaires (Jest) ; test d'intégration HTTP (`scripts/integration-smoke.cjs`)                                      |
| `npm run prisma:migrate` / `prisma:deploy` / `prisma:validate` | Nouvelle migration en développement ; application des migrations existantes ; validation du schéma                      |
| `npm run bootstrap:admin` (alias `seed:admin`)                 | Crée ou met à jour l'administrateur initial (`ADMIN_EMAIL`, `ADMIN_PASSWORD` de 16 caractères minimum)                  |
| `npm run seed:demo`                                            | Données de démonstration, base locale uniquement ([demo-data.md](docs/demo-data.md))                                    |
| `npm run seed:business-demo`                                   | Trois mois d’activité et deux comptes commerciaux, base de développement uniquement ([demo-data.md](docs/demo-data.md)) |
| `npm run seed:catalog`                                         | Import ponctuel du catalogue public D-Solar ([seeds/dsolar-catalog](seeds/dsolar-catalog/README.md))                    |
| `npm run sync:catalog`                                         | Synchronisation du catalogue ERP vers le site D-Solar ([dsolar-site-sync.md](docs/dsolar-site-sync.md))                 |
| `npm run test:catalog-sync`                                    | Tests du script de synchronisation                                                                                      |

## Architecture

- `src/modules/` : 16 modules métier, présentation, application, domaine et infrastructure.
- `src/infrastructure/` : infrastructure commune, sécurité HTTP et Prisma.
- `src/shared/` : fonctions et types partagés.
- `scripts/` : intégration, graines (`seed-*`), synchronisation du catalogue et provisionnement des privilèges SQL.
- `prisma/` : schéma et migrations versionnées.
- `seeds/` : jeux de données du catalogue.
- `docs/` : documentation technique du backend.

Les controllers délèguent la logique métier aux services applicatifs ; les repositories gèrent la persistance.
TypeScript strict, ESLint, validations et messages API en français.

## Déploiement

L'image de production se construit depuis la racine du dépôt avec `docker build -f backend/Dockerfile -t dsolar-erp-api ./backend`. Le service Render est décrit dans `../render.yaml` et utilise `backend/` comme contexte Docker.

Le conteneur démarre `dist/main.js` et écoute le port fourni par Render sur `0.0.0.0`. Il ne lance pas les migrations au démarrage. Les appliquer séparément depuis `backend/` avec `npm run prisma:deploy`, après revue, sauvegarde et vérification de la cible `DIRECT_URL`. Avant de démarrer Render, créer le login runtime puis appliquer `scripts/provision-runtime-role.sql` selon [la procédure de sécurité](docs/database-security.md).

Dans Render, renseigner `DATABASE_URL` avec le login runtime limité et `CORS_ORIGINS` avec l'origine Vercel, ainsi que les secrets JWT générés par le Blueprint. `DIRECT_URL` ne doit pas être transmis au service : il sert uniquement à la migration manuelle hors ligne. Le Blueprint impose `DB_REQUIRE_RESTRICTED_ROLE=true`, donc l'API refusera de démarrer si le compte ou les privilèges ne sont pas prêts. Laisser `ENABLE_SWAGGER=false` en production et garder une seule instance tant que `LEDGER_AUTOMATION_WORKER=true`.

Voir [la documentation de sécurité PostgreSQL](docs/database-security.md).
