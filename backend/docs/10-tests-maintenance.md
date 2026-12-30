# Tests, CI/CD et maintenance

## Situation de référence

Le dépôt contient un backend NestJS (tests Jest sous `src/`, plus des scripts d'intégration sous `scripts/`) et un frontend Angular (tests Vitest). L'intégration continue rejoue l'ensemble à chaque push et pull request ; un pipeline vert ne vaut que pour la version du code testée.

## Tests locaux

Depuis backend/ :

```bash
npm ci
npm run prisma:generate
npm run prisma:validate
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
node --test scripts/local-integration-database.test.cjs
```

Jest exécute les fichiers .spec.ts situés sous src/. Les tests conditionnels PostgreSQL ne tournent pas systématiquement dans la suite unitaire. Les tests d'intégration nécessitent une base locale dédiée dsolar_test et les variables définies dans le workflow. Ne pas employer Neon de production, même pour une seule suite.

## GitHub Actions

Trois workflows existent dans [.github/workflows](../../.github/workflows) : [ci.yml](../../.github/workflows/ci.yml) (point d'entrée : appelle la validation, puis une porte de qualité et la publication), [validation.yml](../../.github/workflows/validation.yml) (les contrôles) et [deploy.yml](../../.github/workflows/deploy.yml) (paquet de déploiement et mise en production par SSH). `validation.yml` comporte cinq jobs :

| Job                          | Contenu                                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| backend-quality              | Génération/validation Prisma, TypeScript, ESLint, Jest, compilation, garde de base locale, synchronisation du catalogue, Prettier |
| backend-dependency-security  | Installation sans scripts, npm audit des dépendances de production au seuil high                                                  |
| backend-postgres-integration | Service PostgreSQL 16 éphémère, migrations, smoke, intégrations métier et contrôles de rôle SQL                                   |
| frontend-quality             | Typage, ESLint, Prettier, tests Vitest et compilation Angular                                                                     |
| api-contract-integration     | Contrats d'authentification du frontend confrontés au vrai backend sur PostgreSQL éphémère                                        |

Tous les fichiers `*.integration.spec.ts` sont lancés automatiquement : un nouveau test ne demande aucun changement du workflow. Les tests d'intégration couvrent parcours commercial avec avoirs et deux tranches, isolation par magasin et par portefeuille commercial, trésorerie, dépenses, retours fournisseurs, comptabilité automatique, limitation des requêtes d'authentification, paramètres et notifications. Le job provisionne un rôle runtime restreint et vérifie le refus d'un propriétaire ou d'un rôle dont les droits ont dérivé.

Les tests HTTP sur notifications et images se trouvent dans [new-endpoints.spec.ts](../src/infrastructure/http/new-endpoints.spec.ts). Ils utilisent NestJS et des doubles des ports ; ils ne remplacent pas des tests de bout en bout sur une base réelle de préproduction.

Consulter [l'organisation CI/CD](../../.github/README.md).

## Préparer une modification

1. Identifier le module et le contrat API concerné ; créer des tests de régression.
2. Ajouter ou modifier le port, le service/domaine et le repository selon le besoin, sans introduire de logique métier dans le controller.
3. Ajouter une migration versionnée si le schéma doit évoluer. Vérifier les droits runtime et les invariants SQL.
4. Ajouter la permission de route et tester les accès négatifs (sans jeton, autre magasin, rôle insuffisant, ressource inexistante).
5. Vérifier l'idempotence, la concurrence et la cohérence des montants pour toute mutation financière ou de stock.
6. Exécuter les contrôles locaux et le CI ; relire les changements de migrations et de contrats.
7. Mettre à jour les documents de référence et le frontend si le contrat a changé.

## Limites des validations

Une suite verte atteste les scénarios couverts, pas une garantie absolue d'absence de vulnérabilité ou de bug. Il reste nécessaire de valider la recette utilisateur, les performances sous charge, les données historiques, les restaurations, les règles comptables et fiscales applicables et le déploiement réel. Ne jamais effectuer une migration de production simplement pour confirmer un test.

Les règles de TypeScript strict, no-explicit-any et no-unsafe-* protègent le code de production ; les mocks de tests sont soumis à des règles adaptées. Ne pas affaiblir la configuration pour faire passer artificiellement le pipeline.
