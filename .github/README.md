# CI/CD — DSolar-ERP

## Responsabilités des trois workflows

```mermaid
flowchart TD
  A[Push / PR / déclenchement manuel] --> B[ci.yml — orchestration]
  B --> E[validation.yml — qualité backend et frontend]
  E --> T[PostgreSQL et navigateur — intégration]
  T --> F[deploy.yml — assemblage de la livraison]
  F --> G[Bundle versionné + SHA256]
  G --> H{Main + demande manuelle explicite}
  H -->|Non| I[Artefact disponible]
  H -->|Oui| J[Environnement production]
  J --> K[Adaptateur SSH serveur]
```

- `ci.yml` est le déclencheur unique. Il orchestre validation, contrôle global et livraison.
- `validation.yml` regroupe les contrôles backend, frontend, sécurité des dépendances, PostgreSQL éphémère et intégration API/navigateur.
- `deploy.yml` assemble les artefacts du commit validé. Son job de production actuel est un ancien déploiement SSH/VPS ; il ne déploie pas sur Render ni Vercel.

`validation.yml` lance en parallèle les contrôles de qualité backend, l'audit des dépendances, l'intégration PostgreSQL et la qualité frontend. Le parcours API et navigateur attend la compilation backend et frontend, puis réutilise leurs artefacts du même commit sans les recompiler. Le serveur HTTP de test est limité à localhost et transmet les requêtes API au backend éphémère. Chromium est mis en cache par version exacte ; les dépendances système restent vérifiées. Toute erreur de validation bloque le contrôle global et l'assemblage. Les workflows réutilisables ne possèdent pas de déclencheur push autonome. Les validations ordinaires peuvent annuler une validation obsolète de la même branche ; une mise en production manuelle utilise un groupe de concurrence distinct et ne peut pas être annulée par un nouveau push. Les anciens workflows ponctuels qui modifiaient Git sont retirés ; l'historique Git les conserve. Les contrôles utilisent des permissions de lecture ; aucun commit automatique ni désactivation de tests.

## Politique de branches

- dev : développement et validation complète sur des bases de test éphémères, aucune migration automatique sur Neon ni production.
- Pull request vers dev ou main : mêmes validations sur le commit de fusion GitHub, aucun déploiement de production. Un push sur une branche protégée et une PR peuvent viser deux arbres différents ; leurs contrôles ne sont pas interchangeables. La concurrence annule les validations obsolètes de la même référence.
- main : livraison du commit validé. Render est configuré pour un déploiement manuel ; régler séparément les déploiements Git Vercel selon la politique de production souhaitée.
- Ne pas activer `deploy_production` pour les PaaS : ce paramètre appelle encore le chemin SSH/VPS historique.

Configurer une règle de protection de main et dev dans GitHub, avec PR et statut obligatoire **Contrôle qualité global** (sélectionner le nom effectivement affiché dans les checks). Configurer l'environnement GitHub production avec reviewers requis et restriction à main ; ces protections dépendent des paramètres et de l'offre GitHub, et ne sont pas créées par YAML. Ne pas donner de secrets de production aux jobs CI.

## Migrations de développement

Le pipeline valide les migrations sans accès à une base distante. Pour mettre à jour la branche Neon develop, utiliser une procédure distincte depuis un environnement autorisé, avec une connexion directe configurée localement et les droits nécessaires. Vérifier la cible et les sauvegardes avant `npm run prisma:deploy`, puis exécuter `npx --no-install prisma migrate status` dans `backend/`. Aucun identifiant de base distante ne doit être ajouté au dépôt.

## Artefacts

Chaque build fournit backend-<SHA> et frontend-<SHA>, conservés 14 jours. Le workflow de livraison produit dsolar-release-<SHA> (30 jours), contenant :

- COMMIT : identifiant exact de la version ;
- SHA256SUMS : sommes de contrôle ;
- backend.tar.gz : code compilé, manifests npm et schéma/migrations Prisma ;
- frontend.tar.gz : site Angular compilé.

Le bundle n'inclut ni .env ni identifiants Neon. Le serveur doit installer les dépendances du backend à partir du lockfile et générer Prisma pour son environnement cible ; les artefacts ne contiennent pas node_modules. La base PostgreSQL de CI est détruite après le job.

## Hébergement Render et Vercel

Le backend se déploie avec `render.yaml` et `backend/Dockerfile`. Render écoute `/api/v1/health`; fournir un `DATABASE_URL` avec un rôle runtime limité et `CORS_ORIGINS`. Le Blueprint impose `DB_REQUIRE_RESTRICTED_ROLE=true` et désactive les déploiements automatiques. Ne pas transmettre `DIRECT_URL` ou les droits propriétaire au processus NestJS. Le frontend se déploie depuis `frontend/` avec `frontend/vercel.json`, qui sert Angular et relaie `/api/*` vers le service Render.

La configuration des fournisseurs n'est pas un déploiement : créer les projets Render et Vercel dans leurs interfaces, relier le dépôt et vérifier le domaine réel Render avant la première publication. Si son domaine diffère, mettre à jour la destination du rewrite dans `frontend/vercel.json`. Régler `CORS_ORIGINS` avec l'origine HTTPS de production Vercel.

Appliquer les migrations de production séparément, après sauvegarde et vérification de la cible. Elles ne sont pas exécutées au démarrage du conteneur ni par le workflow. Utiliser une connexion directe avec les droits de migration et garder un compte runtime aux droits limités.

L'ancien job SSH/VPS reste dans `deploy.yml` pour l'instant. Ne pas fournir ses secrets ni l'activer pour Render/Vercel ; il devra être remplacé si le déploiement PaaS doit être déclenché directement par GitHub Actions. Le contrôle de santé public ne certifie pas à lui seul la disponibilité de la base ou des fonctions comptables.
