# Jeu de données de démonstration

Depuis `backend/`, lancer :

```bash
npm run seed:demo
```

Appliquer les migrations avant le seed. Le script génère ensuite le client Prisma, puis ajoute des données d’exemple de façon idempotente. Il ne supprime ni ne réinitialise les enregistrements existants. Il refuse de s’exécuter hors de `NODE_ENV=development`, avec le rôle runtime restreint, ou sur une base autre que locale `dsolar_dev`/`dsolar_erp` et l’endpoint Neon develop DSolar explicitement autorisé dans le script.

Comptes de démonstration :

| Rôle           | E-mail                      | Mot de passe initial |
| -------------- | --------------------------- | -------------------- |
| Administrateur | `demo.admin@dsolar.sn`      | `Demo1234!`          |
| Magasinier     | `demo.magasinier@dsolar.sn` | `Demo1234!`          |

Le rôle COMMERCIAL existe grâce à la migration `20270102`, mais le seed ne crée aucun compte commercial : en créer un depuis l'écran Utilisateurs.

Le jeu couvre les utilisateurs et leurs accès, magasins, catégories, marques, régimes de taxe, produits, prix et stocks, fournisseurs, commandes et réceptions fournisseur, retour brouillon, clients, devis, commandes de vente, bons de livraison, facture et avoir de démonstration, transferts et inventaires brouillon, catégories et dépenses, caisse, audit et notifications. Le référentiel comptable et les écritures sont créés par le worker de comptabilité automatique.

Les documents d’achat et les mouvements de stock restent en brouillon pour ne pas modifier artificiellement les quantités disponibles. La facture et l’avoir de démonstration sont datés et sont comptabilisés automatiquement quand le worker a créé une période ouverte. Le seed ne crée pas de comptes, de règles ou d’écritures comptables manuels. Pour tester les transitions métier, confirmez les brouillons depuis l’application : les effets seront créés par les services métier et leurs contrôles d’intégrité.

## Démonstration complète : `seed:business-demo`

```bash
npm run seed:business-demo
```

Ce second script remplit une base **déjà utilisée** (un administrateur, deux magasins actifs, une TVA à 18 %) avec environ trois mois d’activité jusqu’à aujourd’hui. Il passe par les services de l’application : stocks, factures, tickets, caisse, comptabilité et journal d’audit suivent les mêmes règles que les écrans.

- **Comptes** : `employe1@dsolar.sn` et `employe2@dsolar.sn` (rôle COMMERCIAL). Leurs mots de passe sont tirés au hasard et affichés **une seule fois**, à la création ; ils ne sont écrits nulle part. Un compte existant n’est pas modifié.
- **Produits** : matériel agricole, plomberie et électricité, tous types confondus. Aucun produit solaire n’est créé, modifié, vendu ni déplacé.
- **Activité** : fournisseurs, commandes, réceptions, factures et règlements fournisseurs, un retour fournisseur, clients des deux employés, devis dans tous les états, ventes payées en une ou deux fois, livraisons, retours clients, transferts, un ajustement, dépenses, encaissements du jour dans la caisse ouverte, objectifs et relances.
- **Pas d’inventaire physique** : un inventaire porte sur tout le magasin, produits solaires compris.
- **Données fictives** : numéros de téléphone en `77 000 00 xx`, adresses e-mail en `.example`, références contenant `DEMO`.

Le script refuse toute base autre que locale ou de développement. Il peut être interrompu puis relancé : chaque étape terminée est notée dans `IdempotencyKey` (`operation = 'DEMO_SEED'`) et n’est pas refaite. Les opérations sont datées dans le passé et celles de l’administrateur portent le nom du premier administrateur actif. Factures, écritures et journal d’audit étant protégés contre la suppression, ces données ne se retirent pas : ne l’utiliser que sur une base de démonstration.
