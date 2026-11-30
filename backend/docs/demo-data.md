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

Le jeu couvre les utilisateurs et leurs accès, magasins, catégories, marques, régimes de taxe, produits, prix et stocks, fournisseurs, commandes et réceptions fournisseur, retour brouillon, clients, devis, commandes de vente, bons de livraison, facture et avoir de démonstration, transferts et inventaires brouillon, catégories et dépenses, caisse, comptes/journaux/règles comptables, période, rapprochement bancaire, audit et notifications.

Les documents d’achat et les mouvements de stock restent en brouillon pour ne pas modifier artificiellement les quantités disponibles. La facture et l’avoir de démonstration sont datés et peuvent être comptabilisés depuis l’application quand une période ouverte existe. Un exemple d’écriture comptable indépendante, équilibrée et validée, ainsi qu’un relevé bancaire non rapproché, sont fournis pour tester les états financiers et le rapprochement. Pour tester les transitions métier, confirmez les brouillons depuis l’application : les effets seront créés par les services métier et leurs contrôles d’intégrité.
