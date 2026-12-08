# Catalogue public D-Solar

Copie du catalogue https://www.d-solarandagri.com/products récupérée le 7 décembre 2026 via son API publique. Les 23 fiches brutes sont conservées dans `source.json`. `catalog.json` ajoute les chemins locaux des photos et leur empreinte SHA-256. Les photos originales sont conservées dans `assets/`.

Depuis `backend/` :

```bash
npm run seed:catalog -- --check
CATALOG_DATABASE_URL='<connexion de la branche choisie>' npm run seed:catalog -- --apply
```

L'import conserve les noms, descriptions, catégories, prix FCFA et photos. Le site ne publiant pas de SKU, la base attribue une référence séquentielle commune au format `DSA-00000001`. La migration `20261224_automatic_product_sku` applique ce format à tous les produits déjà enregistrés et configure sa génération automatique pour les nouveaux produits manuels et importés. L'unité ERP est PIECE. Les liens PDF et la puissance publiée sont conservés dans la description et dans le fichier source. Les PDF restent hébergés à leur URL d'origine.

Aucun prix d'achat, stock, marque ou régime fiscal n'est inventé. La fiscalité suit donc le comportement par défaut de l'ERP : le catalogue public ne précise pas si ses prix sont HT ou TTC. Les produits de catégorie `kit` sont affichés sur devis par le site ; leur montant numérique publié est conservé et cette présentation est indiquée dans la description.

Le seeder ajoute les éléments absents sans écraser les produits, réglages ou prix déjà modifiés dans l'ERP. Une relance ne duplique pas les produits, prix ou photos. Une nouvelle capture du site nécessite une revue des différences avant mise à jour ; ce seeder n'est pas une synchronisation automatique.

Une photo WebP est conservée dans son format original et dupliquée en PNG sans changement de dimensions pour respecter les formats acceptés par l'ERP. Le manifeste distingue le fichier original de la copie importée.

## Ajouts automatiques toutes les 48 heures

`npm run sync:catalog` interroge l'API publique avec pagination. Le job `dsolar-catalog-sync` de `render.yaml` se déclenche chaque jour à 04:00 UTC (Dakar). Il ne travaille que si le dernier succès enregistré dans l'audit remonte à au moins 48 heures. Après une panne, il réessaie le lendemain ; un redéploiement ne remet pas le délai à zéro. `--force` permet une vérification manuelle anticipée.

Sur Render, renseigner `DATABASE_URL` du job avec la connexion runtime limitée de la base souhaitée. Les secrets restent dans Render. Pour synchroniser aussi develop, créer une seconde instance du même cron avec la connexion develop ; la configuration fournie décrit le job principal sur main. Le job nécessite SELECT/INSERT sur Product, ProductPrice, Category, ImageAsset et AuditLog, ainsi que les privilèges des triggers existants. Aucun changement de schéma n'est requis.

Les nouveaux produits sont ajoutés avec photo compatible PNG, prix publié et référence stable. Chaque produit est importé dans une transaction courte : un échec photo n'insère pas de fiche partielle. Les produits déjà présents sont conservés, y compris les prix et stocks de l'ERP. Les ajouts déjà réussis sont ignorés lors d'une reprise. Deux imports concurrents sont sérialisés par verrou transactionnel et contrôle de l'identifiant source. Les retraits du site ne suppriment rien dans l'ERP. Le compte rendu et les échecs sont enregistrés dans AuditLog, avec logs et code de sortie non nul en cas d'échec.

Cette configuration devient active après publication du code sur main, création du service cron Render et configuration de sa variable DATABASE_URL. Le service web existant n'exécute pas ce job tout seul. Un service cron Render peut entraîner une facturation supplémentaire selon l'offre du compte.
