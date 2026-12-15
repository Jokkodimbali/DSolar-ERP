# Catalogue public D-Solar

Copie du catalogue https://www.d-solarandagri.com/products récupérée le 7 décembre 2026 via son API publique. Les 23 fiches brutes sont conservées dans `source.json`. `catalog.json` ajoute les chemins locaux des photos et leur empreinte SHA-256. Les photos originales sont conservées dans `assets/`.

Depuis `backend/` :

```bash
npm run seed:catalog -- --check
CATALOG_DATABASE_URL='<connexion de la branche choisie>' npm run seed:catalog -- --apply
```

L'import conserve les noms, descriptions, catégories, prix FCFA et photos. Le site ne publiant pas de SKU, la base attribue une référence séquentielle commune au format `DSA-00000001`. La migration `20261224_automatic_product_sku` applique ce format à tous les produits déjà enregistrés et configure sa génération automatique pour les nouveaux produits manuels et importés. L'unité ERP est PIECE. Les liens PDF et la puissance publiée sont conservés dans la description et dans le fichier source. Les PDF restent hébergés à leur URL d'origine.

Aucun prix d'achat, stock, marque ou régime fiscal n'est inventé. La fiscalité suit donc le comportement par défaut de l'ERP : le catalogue public ne précise pas si ses prix sont HT ou TTC. Les produits de catégorie `kit` sont affichés sur devis par le site ; leur montant numérique publié est conservé et cette présentation est indiquée dans la description.

Le seeder ajoute les éléments absents sans écraser les produits, réglages ou prix déjà modifiés dans l'ERP. Une relance ne duplique pas les produits, prix ou photos. Une nouvelle capture du site nécessite une revue des différences avant mise à jour ; ce seeder n'est pas une synchronisation automatique (voir la section ci-dessous).

Une photo WebP est conservée dans son format original et dupliquée en PNG sans changement de dimensions pour respecter les formats acceptés par l'ERP. Le manifeste distingue le fichier original de la copie importée.

## Synchronisation automatique : ERP vers le site

L'import ci-dessus est ponctuel (`seed:catalog`) : il copie le site public vers l'ERP. Le sens inverse est automatique. `npm run sync:catalog` envoie le catalogue de l'ERP, qui est la source de vérité, vers le site D-Solar. Le service cron `dsolar-catalog-sync` de `render-catalog-sync.yaml` s'exécute toutes les 6 heures (`0 */6 * * *`). Les règles, le contrat attendu côté site, la reprise après erreur et les variables Render sont décrits dans [dsolar-site-sync.md](../../docs/dsolar-site-sync.md). Les tests du script se lancent avec `npm run test:catalog-sync`.
