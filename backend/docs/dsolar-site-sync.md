# Liaison entre l’ERP et le site public

L’ERP est la source de vérité. Deux échanges le relient au site :

- **Catalogue, de l’ERP vers le site** : le cron Render pousse les produits toutes les 6 heures et relance les cycles incomplets au prochain passage.
- **[Commandes](#commandes-du-site), du site vers l’ERP** : chaque commande devient aussitôt un devis proforma émis. Le client télécharge sur le site le devis, puis la facture de l’ERP.

## Contrat requis côté site

Le job reste volontairement en échec fermé tant que ces routes ne sont pas déployées. Il ne retombe jamais sur `POST /api/products`, qui crée un identifiant aléatoire et pourrait créer des doublons après une réponse réseau perdue.

- `POST /api/auth/login` : connexion admin existante, renvoie `accessToken`.
- `GET /api/products/integrations/erp/health` : route admin, renvoie `{ "ready": true, "version": 1, "taxRate": true, "sheets": true }`. Les champs `taxRate` et `sheets` indiquent que le site accepte le taux de TVA et les documents PDF ; sans eux, l’ERP ne les envoie pas.
- `PUT /api/products/integrations/erp/:erpProductId` : route admin d’upsert, avec une contrainte unique sur `Product.id`. `erpProductId` est l’UUID du produit ERP et devient l’identifiant du produit site. Une répétition du même `PUT` met à jour la même ligne. La réponse doit contenir `id` égal à `erpProductId`. Le DTO dédié accepte le SKU ERP, les noms jusqu’à 200 caractères et les descriptions vides jusqu’à 200 000 caractères. Le SKU est unique côté site.
- `GET /api/cloudinary/signature/erp-product/:erpProductId` : route admin qui signe l’envoi image avec le `public_id` stable `erp-products/erp-product-${erpProductId}` et `overwrite: true`. Le préfixe est inclus dans le public ID pour ne pas dépendre du mode de dossiers Cloudinary. Un nouvel envoi remplace l’image du même produit au lieu d’en créer une seconde. Le contrat accepte seulement JPEG/PNG et une image de 2 Mio maximum, comme l’ERP.
- `GET /api/cloudinary/signature/erp-sheet/:erpProductId` : même principe pour le document PDF, avec le `public_id` stable `erp-sheets/erp-sheet-${erpProductId}`, distinct de la photo. PDF de 4 Mio maximum, comme l’ERP.

Le DTO d’upsert accepte `sku`, `name`, `description` (vide autorisé), `category`, `family` (`solar`, `agricultural`, `plumbing` ou `electricity`), `price` TTC, `wattage`, `stock`, `imageUrl` nullable, `isApproved` et `taxRate` (0 ou 18, conservé avec chaque ligne de commande). La famille vient de la racine de catégorie ERP et alimente les sections publiques du catalogue. `pdfUrl` n’est envoyé que si le produit a un document PDF dans l’ERP ; `specs` est toujours omis. Dans les deux cas, la valeur déjà présente sur le site est sinon conservée. Le handler ne doit pas émettre un nouvel événement « produit créé » lors d’une mise à jour.

Le site n’a plus d’écran ni de route pour créer, modifier ou supprimer un produit : seul ce `PUT` écrit dans son catalogue.

## Mapping de données

- `Product.id` devient l’identifiant stable côté site.
- Toutes les familles de produits sont synchronisées. La catégorie détaillée reste le filtre de catégorie ; la famille ERP alimente les sections Solaire, Agricole, Plomberie et Électricité du catalogue public.
- `ProductPrice.salePrice` est HT. Le cron ajoute le régime fiscal du produit (ou le taux par défaut valide de l’entreprise) et accepte uniquement 0 % ou 18 %.
- La prévalidation vérifie aussi que le régime affecté respecte la règle automatique : batteries, panneaux, régulateurs et supports à 0 % ; autres références à 18 % ; « Control Box » à 18 %. Un produit incohérent bloque le cycle avant tout envoi.
- Le stock publié est la somme des quantités disponibles dans les magasins actifs, arrondie à l’entier inférieur et jamais négative. Le site en retire les quantités de ses commandes dont le devis n’est pas encore validé.
- La puissance est extraite seulement lorsqu’un nombre explicite suivi de `W`, `Wp`, `kW` ou `kWp` est présent dans le nom ou la description. `kWh` n’est pas interprété comme une puissance. À défaut, la valeur technique 0 signifie « non renseigné » et le site doit masquer son badge de puissance.
- Le produit actif devient visible (`isApproved: true`). Un produit désactivé est conservé sur le site mais dépublié (`isApproved: false`).
- La dernière photo produit ERP (JPEG ou PNG) est envoyée avec une identité Cloudinary stable. Une photo inchangée n’est pas renvoyée.
- Le dernier document PDF du produit est envoyé de la même façon et apparaît sur la fiche du site. Un PDF inchangé n’est pas renvoyé. La migration `20270116_product_technical_sheet` doit avoir été appliquée à la base de l’ERP (`npm run prisma:deploy`).
- Un produit actif sans prix de vente en vigueur bloque la prévalidation du cycle avant toute écriture.

## Reprise après erreur et doublons

Le job vérifie le contrat avant tout envoi de photo ou de produit. Les requêtes de lecture et les `PUT` sont réessayées ; les `POST` de création produit ne le sont pas. Le `PUT` stable et l’identifiant Cloudinary stable rendent les relances idempotentes si Render, le réseau ou la base tombe après une écriture distante.

Chaque produit réussi est journalisé dans `AuditLog`. Le cycle n’est marqué complet que si tous les produits sont synchronisés. Un cycle partiel sort en erreur et sera repris au prochain déclenchement, sans créer de nouvelles identités.

Le seed du catalogue public conserve les identifiants du site comme `Product.id` dans l’ERP ; ces fiches retrouvent donc la même ligne distante. Une fiche créée séparément sur le site avec un autre UUID ne peut pas être rapprochée automatiquement par nom : elle doit être rapprochée une seule fois avant activation du cron. Le job ne fusionne jamais deux produits sur la seule base d’un nom ressemblant.

## Commandes du site

Les routes suivantes, sous `/api/v1`, exigent l’en-tête `x-site-key`. Seul le serveur du site les appelle.

- `POST /integrations/site/orders` : reçoit `siteOrderId`, `customer` (`name`, `email`, `phone`, `address`) et `lines` (`sku`, `quantity`, `unitPriceTtc`). L’ERP vérifie le prix et le stock de chaque ligne, puis crée et émet un devis proforma. Répéter la requête avec le même `siteOrderId` renvoie le devis déjà créé.
- `GET /integrations/site/orders/:reference` : renvoie l’état de la commande.
- `GET /integrations/site/orders/:reference/document` : renvoie le PDF du devis, puis celui de la facture dès qu’elle est émise.

La réponse contient `reference`, `number` (numéro du devis), `status`, `reserved` et `invoiceNumber`. Seuls les devis venus du site sont consultables avec cette clé.

**Client** : une fiche existante est reprise si le nom concorde, ainsi que l’e-mail ou le téléphone. Sinon une nouvelle fiche est créée : l’e-mail saisi sur le site n’est pas vérifié, et le devis affiche les coordonnées de la fiche.

**Suite du traitement** : un vendeur ouvre le devis dans **Ventes → Devis proforma**, le valide, livre et facture comme pour toute autre vente. Le site relit l’état toutes les 10 minutes et à l’ouverture de « Mes commandes » :

| Dans l’ERP                                   | Statut sur le site |
| -------------------------------------------- | ------------------ |
| Devis émis, ou commande validée et non payée | En attente         |
| Commande payée, pas encore livrée            | Payée              |
| Livraison partielle                          | Expédiée           |
| Livraison complète                           | Livrée             |
| Devis ou commande annulé                     | Annulée            |

**Stock** : un devis émis ne réserve rien. La réservation a lieu à la validation. D’ici là, une vente en magasin peut prendre le même article. Un devis du site n’a pas de date de validité : si la vente ne se fait pas, annulez-le, sinon le site continue de retirer ces articles du stock affiché.

### Refus et pannes

- **Prix ou stock refusé (`409`)** : le site annule la commande et affiche la raison au client. Après un changement de prix dans l’ERP, les commandes du produit sont refusées jusqu’à la synchronisation suivante du catalogue.
- **ERP injoignable, clé invalide ou `SITE_ACTOR_EMAIL` sans administrateur actif** : le site annule la commande et invite le client à réessayer.
- **Réponse perdue après la création du devis** : le site annule la commande, mais le devis reste dans l’ERP. Si le client recommence, il y aura deux devis. Avant de valider un devis du site, vérifiez qu’il n’en existe pas un second, identique, pour le même client.

### Variables

| Où          | Variable           | Valeur                                                                            |
| ----------- | ------------------ | --------------------------------------------------------------------------------- |
| API ERP     | `SITE_API_KEY`     | Clé secrète de 32 caractères au moins. Sans elle, l’accès reste fermé.            |
| API ERP     | `SITE_ACTOR_EMAIL` | E-mail d’un compte administrateur actif. Les devis du site sont créés en son nom. |
| API du site | `ERP_SITE_KEY`     | Même valeur que `SITE_API_KEY`.                                                   |
| API du site | `ERP_API_URL`      | Adresse de l’API ERP, terminée par `/api/v1`.                                     |

Mettez l’ERP en ligne avant le site : sans ces routes, le site refuse toutes les commandes.

## Variables Render du catalogue

Le service `dsolar-catalog-sync` doit recevoir `DATABASE_URL`, `DSOLAR_SITE_API_URL`, `DSOLAR_SITE_ADMIN_EMAIL` et `DSOLAR_SITE_ADMIN_PASSWORD`. Les deux derniers sont des secrets et ne doivent jamais être commités. Sur un service Render déjà créé, les entrées Blueprint `sync: false` ne remplissent pas rétroactivement les valeurs : elles doivent être ajoutées dans l’environnement du service puis appliquées par un déploiement.

La connexion `DATABASE_URL` du cron utilise le rôle PostgreSQL dédié `dsolar_catalog_sync`. Après les migrations, provisionner ce rôle sur la branche réellement ciblée par le cron avec `backend/scripts/provision-catalog-sync-role.sql`, exécuté par le propriétaire du schéma (`psql "$DIRECT_URL" -v sync_role=dsolar_catalog_sync -f backend/scripts/provision-catalog-sync-role.sql`). Ce rôle peut lire les tables du catalogue, des prix, des régimes fiscaux, des magasins, des stocks et des images, et écrire uniquement les traces nécessaires dans `AuditLog`. Il n’a pas besoin des droits d’écriture métier de l’API ERP. La migration de schéma ne crée pas ce compte et ne remplace pas ce provisionnement.

L’horaire du Blueprint est en UTC. Le job démarre à 00:00, 06:00, 12:00 et 18:00 UTC. Le contrôle du dernier cycle complet limite les écritures à une fois toutes les 6 heures.
