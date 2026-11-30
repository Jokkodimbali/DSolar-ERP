# DSolar-ERP

Logiciel de gestion interne de D-Solar and Agri.

## Organisation du dépôt

```text
DSolar-ERP/
├── backend/          # API NestJS, Prisma, migrations, tests et scripts
├── frontend/         # Application Angular
├── .github/
│   └── workflows/    # Intégration continue
├── .gitignore
└── README.md
```

- [Backend](backend/README.md) : installation, architecture, tests et déploiement.
- [Frontend](frontend/README.md) : interface Angular et instructions de développement.

## Démarrage du backend

```bash
cd backend
npm ci
cp .env.example .env
npm run prisma:generate
npm run start:dev
```

Configurer les secrets locaux avant le démarrage. Les tests d'intégration doivent exclusivement utiliser une base PostgreSQL dédiée aux tests.
Les commandes npm du backend s'exécutent dans `backend/`. Le workflow qualité conserve les tests, la compilation, les contrôles de typage, de sécurité et les migrations sur PostgreSQL éphémère.

Le déplacement du code ne change ni les routes API, ni les modèles Prisma, ni les migrations existantes. Il ne déclenche aucune migration sur la base de production.

## Intégration continue et livraison

[Documentation CI/CD](.github/README.md) — orchestration, validations indépendantes, artefacts et déploiement protégé.

## Docker et hébergement Render / Vercel

Le backend et le frontend ont chacun leur image Docker, avec des contextes séparés :

```bash
docker build -f backend/Dockerfile -t dsolar-erp-api ./backend
docker build -f frontend/Dockerfile -t dsolar-erp-web ./frontend
```

Pour Render, le Blueprint [render.yaml](render.yaml) configure le service API sur la branche `main`, avec `backend/` comme répertoire Docker et `/api/v1/health` comme contrôle de santé. Les déploiements automatiques sont désactivés pour respecter la publication manuelle. Renseigner `DATABASE_URL` avec un rôle runtime limité et `CORS_ORIGINS` avec le domaine Vercel dans les variables du service Render ; ne pas les ajouter au dépôt. `DIRECT_URL` sert uniquement à la migration manuelle et ne doit pas être transmis au service API.

Avant de démarrer l'API en production, appliquer les migrations séparément après sauvegarde et vérification de la base cible, puis créer et provisionner le rôle runtime avec [la procédure PostgreSQL](backend/docs/database-security.md). Le conteneur n'exécute aucune migration. `DATABASE_URL` est l'URL limitée utilisée par l'API ; `DIRECT_URL` est réservé à la procédure manuelle de migration et ne doit pas être fourni au service Render.

Pour Vercel, créer le projet avec `frontend/` comme **Root Directory**, Node.js 22, l'installation `npm ci --include=dev` et le build `npm run build`. [frontend/vercel.json](frontend/vercel.json) publie la sortie Angular et relaie `/api/*` vers `https://dsolar-erp.onrender.com/api/*`, puis renvoie les autres routes vers Angular. Si l'URL Render change, mettre à jour cette destination. Dans Render, régler `CORS_ORIGINS` sur l'origine HTTPS de production du frontend Vercel.

Le Dockerfile frontend sert à exécuter la version statique derrière Nginx hors Vercel. Vercel construit et sert directement Angular ; il ne déploie pas cette image Docker. Garder le backend à une instance tant que le worker comptable automatique tourne dans le processus API.
