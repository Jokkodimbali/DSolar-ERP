# CI/CD — DSolar-ERP

Ce document décrit les automatisations réellement définies dans `.github/workflows/`. Le dépôt contient une application interne Angular et NestJS, ainsi qu’un job qui publie le catalogue ERP vers le site public D-Solar and Agri.

## Déclenchements et parcours

Le workflow [ci.yml](workflows/ci.yml) démarre lors d’un push sur `main` ou `dev`, d’une pull request vers ces branches ou d’un lancement manuel depuis GitHub Actions. Les validations et la création des livrables s’exécutent sur ces événements. Le job `Résultat global des validations` échoue si les validations ne réussissent pas.

La validation appelle [validation.yml](workflows/validation.yml), qui n’a pas de déclencheur autonome. Après le contrôle global, [deploy.yml](workflows/deploy.yml) assemble les artefacts du même commit. Une validation réussie produit donc un livrable ; elle ne met pas automatiquement l’application en production.

Les validations ordinaires d’une même référence peuvent annuler une exécution devenue obsolète. Le lancement manuel de production utilise un groupe de concurrence séparé et n’est pas annulé par un nouveau push.

## Vérifications exécutées

Le workflow vérifie les composants du projet séparément :

- **Backend NestJS / Prisma :** génération et validation du client Prisma, typage TypeScript, ESLint, tests Jest, compilation et contrôle local de la configuration PostgreSQL.
- **Migrations et intégration backend :** migrations appliquées sur PostgreSQL 16 éphémère, vérification de leur état et de leur réexécution, puis tests d’intégration des modules métier et des permissions du rôle runtime.
- **Frontend Angular :** vérification TypeScript, ESLint, tests Vitest, compilation et audit des dépendances de production.
- **Contrats HTTP :** démarrage du véritable backend avec PostgreSQL éphémère et vérification des contrats d’authentification consommés par le frontend.

Le pipeline ne lance pas de recette visuelle dans un navigateur. Les tests PostgreSQL utilisent des bases jetables dans GitHub Actions ; aucune migration ou donnée de test n’est envoyée vers Neon ou vers la base de production. Les contrôles n’ont que des permissions GitHub en lecture et ne créent pas de commit automatiquement.

## Livrables

Après validation, GitHub Actions publie les artefacts `backend-<SHA>` et `frontend-<SHA>` pour 14 jours. Le workflow de livraison les assemble dans `dsolar-release-<SHA>` pour 30 jours. Le bundle contient :

- `COMMIT`, le SHA du commit livré ;
- `SHA256SUMS`, les sommes de contrôle ;
- `backend.tar.gz`, le backend compilé, les fichiers npm et le schéma avec les migrations Prisma ;
- `frontend.tar.gz`, les fichiers Angular compilés.

Les artefacts ne contiennent ni `node_modules`, ni fichier `.env`, ni identifiants de base de données. Le job de production valide les archives et leurs sommes avant leur transfert.

## Publication manuelle par GitHub Actions

Le job de production de `deploy.yml` ne s’exécute que si toutes les validations réussissent, si le workflow a été lancé manuellement sur `main` et si l’option `deploy_production` a été activée. Il utilise l’environnement GitHub `production`, vérifie que le commit lancé est toujours le sommet de `main`, puis transmet le bundle par SSH à `/usr/local/bin/dsolar-deploy <SHA>`.

Ce chemin est un déploiement **SSH vers un serveur/VPS**. Il nécessite les secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` et `DEPLOY_KNOWN_HOSTS`, ainsi que l’adaptateur `/usr/local/bin/dsolar-deploy` sur le serveur. L’adaptateur doit vérifier les sommes, activer la version et renvoyer exactement le SHA déployé. Ce job ne déploie pas sur Render ni sur Vercel. Ne pas activer `deploy_production` pour publier sur ces plateformes.

Les approbateurs, les restrictions de branche de l’environnement `production`, les règles de protection de `main` et `dev`, ainsi que les statuts exigés pour fusionner une pull request se règlent dans les paramètres GitHub ; leur présence n’est pas garantie par les fichiers YAML. Pour protéger les branches, exiger une pull request et le statut `Résultat global des validations`, après avoir confirmé le nom affiché par GitHub Actions.

## Render et Vercel

La configuration des plateformes est distincte du job SSH :

- [render.yaml](../render.yaml) décrit l’API NestJS sur `main`, avec déploiement automatique désactivé et contrôle `/api/v1/health`. Render doit recevoir `DATABASE_URL` avec le rôle runtime restreint et `CORS_ORIGINS`. Le conteneur ne lance pas les migrations. `DIRECT_URL` reste réservé aux opérations de migration contrôlées et ne doit pas être fourni à l’API.
- Le même Blueprint décrit le job Render `dsolar-catalog-sync`, exécuté toutes les six heures. Il publie les produits de l’ERP vers le site et transmet leur famille — Solaire, Agricole, Plomberie ou Électricité. Ses paramètres sont détaillés dans la [documentation de synchronisation](../backend/docs/dsolar-site-sync.md). Il doit disposer de ses propres identifiants et du rôle PostgreSQL dédié ; ne pas ajouter ces secrets au dépôt.
- [vercel.json](../frontend/vercel.json) configure la compilation Angular depuis `frontend/`, le service des fichiers statiques et le relais de `/api/*` vers `https://dsolar-erp.onrender.com/api/*`. Le projet Vercel doit avoir `frontend/` comme répertoire racine et utiliser Node.js 22.

Un changement YAML ne crée pas les projets chez les fournisseurs et ne confirme pas qu’un déploiement est actif. Après configuration ou changement de domaine, vérifier les URL réelles, les variables d’environnement, le contrôle de santé de l’API et l’origine autorisée dans `CORS_ORIGINS`.

## Migrations et bases de données

Les migrations de CI ne tournent que sur le PostgreSQL éphémère du workflow. Pour une base Neon de développement ou de production, utiliser une procédure séparée depuis un environnement autorisé : vérifier l’identité de la base et la branche ciblées, préparer une sauvegarde, puis appliquer les migrations avec les droits dédiés. Vérifier ensuite avec `npx --no-install prisma migrate status` depuis `backend/`. Ne jamais enregistrer une URL de connexion ou un secret dans Git.

## Documentation associée

- [README du projet](../README.md)
- [Installation et qualité du backend](../backend/README.md)
- [Installation et qualité du frontend](../frontend/README.md)
- [Synchronisation du catalogue vers le site public](../backend/docs/dsolar-site-sync.md)
