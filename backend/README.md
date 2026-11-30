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

Les tests PostgreSQL utilisent une base éphémère dédiée (voir le workflow qualité à la racine).
Les migrations versionnées sont conservées dans `prisma/migrations/`.
Leur déplacement n'exige pas de régénération ni de réinitialisation de la base.

## Architecture

- `src/modules/` : modules métier, présentation, application, domaine et infrastructure.
- `src/infrastructure/` : infrastructure commune, sécurité HTTP et Prisma.
- `src/shared/` : fonctions et types partagés.
- `scripts/` : contrôles d'intégration et provisionnement des privilèges SQL.
- `docs/` : documentation technique du backend.

Les controllers délèguent la logique métier aux services applicatifs ; les repositories gèrent la persistance.
TypeScript strict, ESLint, validations et messages API en français.

## Déploiement

L'image de production se construit depuis la racine du dépôt avec `docker build -f backend/Dockerfile -t dsolar-erp-api ./backend`. Le service Render est décrit dans `../render.yaml` et utilise `backend/` comme contexte Docker.

Le conteneur démarre `dist/main.js` et écoute le port fourni par Render sur `0.0.0.0`. Il ne lance pas les migrations au démarrage. Les appliquer séparément depuis `backend/` avec `npm run prisma:deploy`, après revue, sauvegarde et vérification de la cible `DIRECT_URL`. Avant de démarrer Render, créer le login runtime puis appliquer `scripts/provision-runtime-role.sql` selon [la procédure de sécurité](docs/database-security.md).

Dans Render, renseigner `DATABASE_URL` avec le login runtime limité et `CORS_ORIGINS` avec l'origine Vercel, ainsi que les secrets JWT générés par le Blueprint. `DIRECT_URL` ne doit pas être transmis au service : il sert uniquement à la migration manuelle hors ligne. Le Blueprint impose `DB_REQUIRE_RESTRICTED_ROLE=true`, donc l'API refusera de démarrer si le compte ou les privilèges ne sont pas prêts. Laisser `ENABLE_SWAGGER=false` en production et garder une seule instance tant que `LEDGER_AUTOMATION_WORKER=true`.

Voir [la documentation de sécurité PostgreSQL](docs/database-security.md).
