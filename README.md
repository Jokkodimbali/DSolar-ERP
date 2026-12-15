# DSolar-ERP

Logiciel de gestion interne de D-Solar and Agri (Sénégal). Application réservée aux utilisateurs autorisés : elle n'est ni un site marchand ni un portail client.

L'ERP centralise les produits, les stocks par magasin, les prix, les ventes, les achats, la trésorerie et la comptabilité. Son catalogue est aussi la source de vérité du catalogue public D-Solar and Agri.

## Ce que couvre l'application

| Domaine        | Fonctions principales                                                                                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalogue      | Produits classés en quatre sections — matériel solaire, agricole, plomberie, électricité — chacune avec ses champs techniques et ses libellés de prix ; catégories, marques, régimes de TVA, tarifs historisés, photos |
| Stocks         | Quantités entières par magasin, ajustements, transferts entre magasins, inventaires physiques, alertes de stock bas                                                                                                    |
| Achats         | Fournisseurs, commandes d'achat, réceptions, retours et avoirs fournisseurs, factures et paiements fournisseurs                                                                                                        |
| Ventes         | Clients, devis (proformas), commandes, bons de livraison, factures, avoirs, règlements, PDF, ligne « Installation » saisie par l'administrateur                                                                        |
| Finance        | Caisses et sessions de caisse, dépenses, TVA mensuelle                                                                                                                                                                 |
| Comptabilité   | Écritures automatiques conformes SYSCOHADA, balance, états financiers, clôture de période, exports PDF et Excel                                                                                                        |
| Pilotage       | Tableau de bord, notifications, journal d'audit avec position de l'utilisateur, recherche globale                                                                                                                      |
| Administration | Utilisateurs et accès par magasin, paramètres de l'entreprise (identité, logo, cachet, signature, TVA par défaut)                                                                                                      |

### Rôles

Trois rôles internes, créés par l'administrateur :

| Rôle         | Droits                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `ADMIN`      | Toutes les permissions ; voit tous les magasins ; crée les comptes et saisit l'installation                      |
| `MAGASINIER` | Consulte magasins et produits, gère les stocks et les approvisionnements dans les magasins qui lui sont affectés |
| `COMMERCIAL` | Gère les ventes ; consulte produits et stocks de tous les magasins actifs                                        |

Le détail des permissions et des contrôles est dans la [documentation de sécurité](backend/docs/04-securite.md).

## Organisation du dépôt

```text
DSolar-ERP/
├── backend/                    # API NestJS 11, Prisma 6, PostgreSQL : migrations, tests, scripts, documentation
├── frontend/                   # Application Angular 21 (composants standalone, signals)
├── terraform/                  # Contrôles Grafana Cloud (disponibilité et liens cassés) du site déployé
├── .github/workflows/          # Intégration continue et livraison
├── render.yaml                 # Blueprint Render : API et job de synchronisation du catalogue
├── render-catalog-sync.yaml    # Variante du seul job de synchronisation
└── README.md
```

- [Backend](backend/README.md) : installation, architecture, tests et déploiement.
- [Documentation technique du backend](backend/docs/README.md) : architecture, modules, flux métier, sécurité, API (240 routes), données, exploitation.
- [Frontend](frontend/README.md) : interface Angular, routes, session et conventions.
- [Synchronisation du catalogue public](backend/docs/dsolar-site-sync.md) : contrat API, familles, publication et reprise après erreur.
- [CI/CD](.github/README.md) : validations, livrables et déploiement protégé.

## Démarrage local

Prérequis : Node.js 22.12+ (branche 22), npm 11.6.2 et une base PostgreSQL 16 **locale et dédiée** (jamais la base de production). Le backend et le frontend se lancent dans deux terminaux ; le frontend relaie `/api` vers l'API locale.

Terminal 1 — backend :

```bash
cd backend
npm ci
cp .env.example .env          # renseigner une base locale et deux secrets JWT distincts
npm run prisma:generate
npm run prisma:deploy         # applique les migrations sur la base locale
npm run start:dev
```

Créer ensuite le premier administrateur, avec `ADMIN_EMAIL`, `ADMIN_NAME` et `ADMIN_PASSWORD` (16 caractères minimum) fournis dans l'environnement du processus : `npm run bootstrap:admin`. Il n'existe aucune route publique d'inscription.

Terminal 2 — frontend :

```bash
cd frontend
npm ci
npm start
```

Le frontend est servi sur `http://localhost:4200` et l'API sur `http://localhost:3000/api/v1`. Des données de démonstration peuvent être ajoutées avec `npm run seed:demo` (voir [démonstration](backend/docs/demo-data.md)).

## Qualité

Depuis `backend/` : `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build`. Depuis `frontend/` : `npm run check` (typage, ESLint sans avertissement, format, tests Vitest et compilation).

Les tests d'intégration PostgreSQL du backend doivent exclusivement utiliser une base dédiée aux tests ; le workflow qualité les exécute sur un PostgreSQL éphémère. Les migrations de production sont appliquées séparément, après vérification de la base cible et sauvegarde.

## Catalogue interne et site public

Les produits restent gérés dans l'ERP. Le job Render `dsolar-catalog-sync` publie les références vers le site toutes les six heures à partir de `main`. Il transmet la famille issue de la catégorie racine ERP : Solaire, Agricole, Plomberie ou Électricité. Le site public présente ces familles comme sections de filtrage, tout en conservant la catégorie détaillée. Le job utilise des identifiants stables et des mises à jour idempotentes pour éviter les doublons ; les fiches désactivées sont dépubliées.

Pour valider le mapping et le comportement du job sans appeler le site ni écrire dans le catalogue, depuis `backend/` :

```bash
npm ci
npm run test:catalog-sync
```

La synchronisation réelle nécessite les variables Render documentées dans le guide de [synchronisation du catalogue](backend/docs/dsolar-site-sync.md). Ne lancez pas le job réel contre un environnement partagé pour un simple test : il publie les produits de l'ERP.

## Docker et hébergement Render / Vercel

Le backend et le frontend ont chacun leur image Docker, avec des contextes séparés :

```bash
docker build -f backend/Dockerfile -t dsolar-erp-api ./backend
docker build -f frontend/Dockerfile -t dsolar-erp-web ./frontend
```

Pour Render, le Blueprint [render.yaml](render.yaml) configure le service API `dsolar-erp-api` sur la branche `main`, avec `backend/` comme répertoire Docker et `/api/v1/health` comme contrôle de santé, ainsi que le job `dsolar-catalog-sync`. Les déploiements automatiques de l'API sont désactivés pour respecter la publication manuelle. Renseigner `DATABASE_URL` avec un rôle runtime limité et `CORS_ORIGINS` avec le domaine Vercel dans les variables du service Render ; ne pas les ajouter au dépôt. `DIRECT_URL` sert uniquement à la migration manuelle et ne doit pas être transmis au service API.

Avant de démarrer l'API en production, appliquer les migrations séparément après sauvegarde et vérification de la base cible, puis créer et provisionner le rôle runtime avec [la procédure PostgreSQL](backend/docs/database-security.md). Le conteneur n'exécute aucune migration.

Pour Vercel, créer le projet avec `frontend/` comme **Root Directory**, Node.js 22 et le build `npm run build`. [frontend/vercel.json](frontend/vercel.json) publie la sortie Angular (`dist/dsolar-erp/browser`), relaie `/api/*` vers `https://dsolar-erp.onrender.com/api/*`, renvoie les autres routes vers Angular et définit les en-têtes de sécurité. Si l'URL Render change, mettre à jour cette destination. Dans Render, régler `CORS_ORIGINS` sur l'origine HTTPS de production du frontend Vercel.

Le Dockerfile frontend sert à exécuter la version statique derrière Nginx hors Vercel. Vercel construit et sert directement Angular ; il ne déploie pas cette image Docker. Garder le backend à une instance tant que le worker comptable automatique tourne dans le processus API.

## Supervision

Le dossier [terraform/](terraform/README.md) décrit deux contrôles Grafana Cloud sur le site déployé (disponibilité et liens cassés). Ils ne remplacent pas la supervision du processus, de la base et du worker comptable décrite dans l'[exploitation](backend/docs/09-exploitation.md).
