# Flux métier et règles d'intégrité

Les diagrammes décrivent les enchaînements fonctionnels, pas une autorisation de sauter une transition. Les états exacts sont dans [le schéma Prisma](../prisma/schema.prisma). Les exemples sont fictifs et les opérations doivent être exécutées via l'API.

## 1. Mise en service

1. Préparer un environnement PostgreSQL dédié et appliquer les migrations versionnées.
2. Initialiser le premier administrateur par la CLI. Le bootstrap crée les permissions et les rôles ADMIN et MAGASINIER ; le rôle COMMERCIAL est créé par la migration `20270102`.
3. Renseigner les paramètres de l'entreprise, créer les magasins, utilisateurs et affectations.
4. Créer les catégories, marques, régimes fiscaux, produits et tarifs. Chaque produit appartient à une famille (solaire, agricole, plomberie, électricité) qui détermine ses attributs techniques, enregistrés dans `Product.attributes`.
5. Configurer les caisses et, pour la comptabilité, les comptes, journaux, périodes et règles de comptabilisation.

L'initialisation n'est pas répétable sur une base contenant déjà des utilisateurs.

## 2. Stocks, magasins et achats

**Quantités entières partout.** Toutes les quantités de l'ERP (devis, commandes, livraisons, factures, achats, réceptions, retours fournisseurs, transferts, inventaires, ajustements, import du stock initial) sont des nombres entiers d'unités, y compris pour les produits vendus au mètre. La règle est vérifiée à l'écran, par l'API ([stock-quantity.ts](../src/modules/inventory/domain/stock-quantity.ts)) et par des contraintes `CHECK` PostgreSQL sur toutes les quantités saisies (migration `20261231_whole_quantities`). Le stock, les mouvements et la valorisation en découlent et restent donc entiers. Si une base contient des quantités décimales héritées, la migration les signale par un avertissement et n'applique la contrainte qu'aux nouvelles écritures ; un stock décimal hérité se corrige par un inventaire physique (le comptage, entier, ramène le stock à une valeur entière).

```mermaid
flowchart LR
 A[Fournisseur] --> B[Commande d'achat]
 B --> C[Réception brouillon]
 C --> D[Confirmation de réception]
 D --> E[Stock magasin]
 D --> F[Mouvement de stock]
 E --> G[Retour fournisseur]
 G --> H[Avoir fournisseur]
```

Le stock est individualisé par couple magasin/produit. La quantité disponible est la quantité physique moins la quantité réservée. Les écritures de stock passent par des opérations métier et leur journal, jamais par une modification libre de la quantité depuis le frontend. Une réception doit respecter la commande et les quantités restant à réceptionner. Dès la création du brouillon, une quantité supérieure au reste à recevoir est refusée. Les retours vérifient la réception d'origine, les quantités cumulées et les éventuels numéros de série. L'avoir fournisseur est une opération distincte de la sortie de stock.

Un transfert suit brouillon → approbation → expédition → réception. Les écarts à la réception sont enregistrés ; un transfert ne doit pas créer du stock par simple changement de statut. Les magasins doivent être actifs et le périmètre de l'utilisateur contrôlé. La visibilité de transfert peut concerner le magasin source ou destination ; cela ne donne pas automatiquement le droit de réaliser toutes ses transitions.

Un inventaire physique ouvre une session, enregistre les quantités comptées, puis valide les écarts. Si le stock a évolué depuis le comptage, les vérifications transactionnelles doivent empêcher d'appliquer un ajustement devenu obsolète.

Sources : [Inventory](../src/modules/inventory), [Procurement](../src/modules/procurement), [SupplierReturns](../src/modules/supplier-returns).

## 3. Parcours commercial

```mermaid
flowchart TD
 A[Client] --> B[Proforma brouillon]
 B --> C[Proforma émise]
 C --> D[Proforma acceptée]
 C --> E[Expiration ou annulation selon état]
 D --> F[Conversion en commande]
 F --> G[Confirmation et réservation]
 G --> H[Encaissement unique ou deux tranches]
 G --> I[Facture brouillon puis émission]
 G --> J[Bon de livraison puis confirmation]
 I --> K[Avoir sous conditions]
 H --> L[Affectation à la facture]
 J --> M[Consommation du stock réservé]
```

Ce schéma représente les relations : le code autorise plusieurs étapes après confirmation, et n'impose pas dans tous les cas une chronologie stricte acompte avant facture avant livraison. Les états de livraison et de paiement restent distincts. Ne pas afficher un document comme livré parce qu'il est payé.

### Proforma et prix

Une proforma possède des lignes (produit, magasin, quantité, prix unitaire, remise absolue et taux de TVA). Le service vérifie les lignes, le repository le périmètre de magasins et les règles de remise. Chaque article peut recevoir une remise en montant, accordée par l’administrateur seul et jamais supérieure au montant de la ligne. La TVA est de 18 % (TVA-18) par défaut ; elle est de 0 % (TVA-0) pour les panneaux, batteries, régulateurs et supports solaires, selon le type de produit solaire puis le nom (un « coffret de commande » reste à 18 %). La ligne « Installation » (produit fixe `f0000000-0000-4000-8000-000000000001`, SKU INSTALLATION) est une prestation saisie par l'administrateur uniquement : sans TVA, sans stock ni livraison, comptabilisée au compte 706000. Les lignes d'un document sont toujours ordonnées de façon déterministe, par identifiant. Le prix unitaire ne peut jamais être inférieur au prix de vente catalogue en vigueur ([catalogue-price.ts](../src/modules/sales/domain/catalogue-price.ts)) : ce contrôle s'applique à la création, à la modification et à l'émission du devis, et un produit sans prix en vigueur ne peut pas être vendu. Seule la remise réduit le montant d’une ligne. À la validation d’un devis, le paiement est saisi en une fois ou en deux tranches, dans la même transaction que la commande. Le ticket de caisse (un par vente) n’est créé qu’une fois la vente entièrement payée. Une consultation ne persiste pas l'expiration ; le statut effectif est dérivé à la lecture. L'action d'expiration n'est autorisée qu'après l'échéance et est journalisée. La conversion nécessite une proforma acceptée et valide.

Le calcul commun [sales-pricing.ts](../src/modules/sales/domain/sales-pricing.ts) utilise BigInt et l'arrondi au plus proche, demi-unité vers le haut. Quantités entières, prix et remises à deux décimales, TVA à quatre décimales (maximum 100 %). De 1 à 100 lignes. Pour une ligne :

- Net HT = arrondi à 2 décimales de quantité × prix unitaire − remise.
- TVA = arrondi à 2 décimales du net HT × taux / 100.
- TTC = net HT + TVA ; les totaux documentaires sont la somme des lignes.

Exemple : quantité 2, prix unitaire 100 FCFA, remise 10 FCFA, TVA 18 % → HT 190,00, TVA 34,20, TTC 224,20 FCFA. Il s'agit d'un exemple de calcul, pas d'une prescription fiscale. Le taux réel provient des données métier validées.

### Commande, facture et livraison

La confirmation de commande réserve le stock. La facture est dérivée de la commande et contrôlée sur ses totaux. Une facture active interdit l'annulation de la commande. Une facture reprend exactement les lignes, prix, remises, taux de TVA et totaux de sa commande et ne se modifie jamais : son émission est refusée si elle ne correspond plus à la commande. Les paiements étant suivis sur la commande, cette égalité garantit que le compte client 411 est soldé quand la commande est payée. Une commande a au plus une facture non annulée ; annuler un brouillon permet de la refacturer. La livraison doit respecter les quantités commandées, les livraisons déjà effectuées et les réservations. La confirmation consomme le stock dans une transaction.

Les documents PDF (proforma, facture, bon de livraison et reçu de paiement) sont générés à partir des données persistées, avec contrôle de droits. La version des paramètres de société est capturée pour préserver l'identité du document émis. Les anciennes données antérieures à cette fonctionnalité peuvent ne pas disposer d'un instantané. Les coordonnées client et libellés produit ne sont pas tous historisés.

### Paiements et avoirs

Un paiement est un enregistrement d'encaissement (pas une transaction exécutée chez Wave ou Orange Money). Moyens autorisés : CASH, BANK_TRANSFER, CHEQUE, MOBILE_MONEY, OTHER. Au maximum deux paiements actifs ; si le premier est partiel, le second doit solder la commande après avoirs. Le montant doit être positif et ne pas dépasser le solde. La clé d'idempotence est obligatoire : une répétition identique ne doit pas créer de nouvel encaissement ; une réutilisation incompatible est rejetée.

Montant net = total brut − avoirs ; reste à payer = montant net − paiements actifs. Exemple : 224,20 FCFA brut, 11,80 FCFA d'avoir, 100,00 FCFA encaissés → net 212,40 FCFA, deuxième règlement 112,40 FCFA.

Le statut brut historique `paymentStatus` peut différer de `netPaymentStatus` lorsque des avoirs existent. Utiliser le résumé pour afficher le statut net, `remaining`, `consistent`, `canRecord` et `nextPaymentMustSettle`. Ne pas dériver le solde net d'une liste de paiements partielle.

L'avoir est ventilé en lignes de facture et contrôlé par rapport au solde non encaissé et aux affectations. Un paiement affecté ou rapproché doit être régularisé suivant les règles du repository avant contrepassation. Les corrections ne sont pas des suppressions physiques.

Sources : [calcul des prix](../src/modules/sales/domain/sales-pricing.ts), [résumé des paiements](../src/modules/sales/domain/order-payment-summary.ts), [repositories commerciaux](../src/modules/sales/infrastructure).

Le NINEA est unique parmi les fournisseurs et parmi les clients, sans tenir compte des espaces ni de la casse (index unique, migration `20270110_unique_tax_id`). La migration refuse de s'appliquer tant que des doublons existent et les nomme.

**Valider le devis.** À l’écran, un seul bouton (`POST /sales-orders/validate-proforma/:id`) émet et accepte le devis, crée la commande et la confirme en réservant le stock, dans une seule transaction : si le stock est insuffisant, rien n’est modifié. Selon le choix fait à la validation, le règlement total est encaissé aussitôt, ou seulement la première des deux tranches.

**Facture automatique.** Le règlement qui solde la commande crée et émet sa facture (ou émet le brouillon existant) dans la même transaction.

**Retour client** (administrateur, depuis la facture émise). Seules les quantités livrées et non encore rendues sont acceptées. L'opération crée l'avoir, remet les articles en stock sauf s'ils sont déclarés abîmés, et rembourse ce que le client a payé au-delà de ce qu'il doit désormais (`CustomerRefund`, comptabilisé à l'inverse d'un règlement). Un remboursement en espèces exige une seule caisse ouverte dans le magasin. Une commande remboursée n'autorise plus la contrepassation de ses règlements.

**Écritures simultanées.** Les ventes courantes (devis, commandes, encaissements, livraisons, factures), les transferts et les ajustements de stock emploient ReadCommitted avec des verrous explicites : une opération attend celle qui la précède au lieu d'être rejetée. Les règles à respecter pour toute nouvelle transaction sont dans [sales-transaction.ts](../src/modules/sales/infrastructure/sales-transaction.ts) : verrouiller le devis, la commande ou la facture avant de le lire, et modifier le stock par une mise à jour conditionnelle. Avoirs, contrepassations, réceptions, trésorerie et comptabilité restent en Serializable. Un rejet de PostgreSQL (conflit ou interblocage) est rejoué automatiquement, jusqu'à six essais ([retry-write-conflict.ts](../src/infrastructure/prisma/retry-write-conflict.ts)). Une pièce comptable croisée par une vente repart au cycle suivant, sans être signalée en échec.

**Plusieurs vendeurs sur le même devis.** Le client envoie `seenLineIds`, les identifiants des lignes qu'il a affichées, à la modification (`PUT /proformas/:id`) et à la validation (`POST /sales-orders/validate-proforma/:id`). Chaque modification recrée les lignes : si elles ne correspondent plus, la réponse 409 nomme le collègue et rien n'est enregistré. Sans `seenLineIds`, ce contrôle n'a pas lieu. Un second vendeur qui valide et encaisse un devis déjà validé reçoit aussi un 409 ; le même vendeur peut relancer sa demande sans doublon ([proforma-teamwork.ts](../src/modules/sales/infrastructure/proforma-teamwork.ts)).

### Portefeuille commercial

Chaque client a au plus un commercial responsable (`Customer.commercialId`). Le client créé par un commercial lui revient ; celui créé par l'administrateur reste sans commercial jusqu'à son attribution. **Les clients sont communs à l'équipe** : chaque commercial peut rechercher un client déjà enregistré, le sélectionner et lui vendre, sans attribution. Sans recherche, sa liste montre les clients dont il est responsable et ceux à qui il a fait un devis. Il ne voit pas quel collègue suit un client, et seuls le responsable et l'administrateur modifient sa fiche.

**Une vente appartient au commercial qui la fait** : devis, commande, factures et relances portent son identifiant, même si le client est suivi par un collègue. Un devis fait par l'administrateur revient au responsable du client. Un commercial ne voit que ses propres ventes ; l'administrateur voit tout.

**Client déjà enregistré.** Un client ne peut pas être créé deux fois, même par deux commerciaux au même instant. La création et la modification sont refusées (409) si une autre fiche a le même téléphone (espaces et indicatif 221 ignorés), le même e-mail, ou le même nom (accents, casse et espaces ignorés) quand l'une des deux fiches n'a pas de téléphone. Deux homonymes restent possibles si chacun a son propre téléphone. Le message donne le nom de la fiche existante ; la page de vente la propose aussitôt dans les résultats, à choisir en un clic. La recherche a les mêmes tolérances que ce contrôle, si bien qu'un client refusé est toujours trouvable ([customer-duplicate.ts](../src/modules/sales/infrastructure/customer-duplicate.ts)).

**Attribution** (administrateur, fiche client). Les devis et commandes en cours de l'ancien responsable, leurs factures et ses relances à faire suivent le nouveau. Une vente soldée, ou faite par un autre commercial, reste à celui qui l'a faite. Les documents encore sans responsable et les ventes en cours d'un commercial désactivé sont attribués aussi. L'attribution attend les ventes en cours sur ce client, pour ne laisser aucun document à l'ancien responsable.

**Reprise des données existantes.** La migration `20270113_commercial_portfolio` retrouve le responsable dans le journal d'audit : le commercial qui a créé le client, sinon le dernier qui lui a fait un devis. Ce que seul l'administrateur a saisi reste à attribuer.

**Indicateurs du mois**

| Indicateur             | Calcul                                                                      |
| ---------------------- | --------------------------------------------------------------------------- |
| Chiffre d'affaires net | Factures émises moins avoirs, comme le tableau de bord général              |
| Ventes confirmées      | Commandes créées dans le mois et encore confirmées ou livrées               |
| Encaissements          | Règlements moins annulations et remboursements                              |
| Impayés                | Reste à payer de toutes les commandes confirmées, quel que soit le mois     |
| Taux de conversion     | Devis créés dans le mois et acceptés, sur tous les devis créés dans le mois |

L'administrateur fixe par commercial et par mois un objectif de chiffre d'affaires, de nombre de ventes et d'encaissements (`CommercialGoal`) ; 0 signifie « aucun objectif ». L'avancement de l'équipe ne compte que les commerciaux qui ont l'objectif.

**Échéances et relances.** L'échéance du solde (`SalesOrder.paymentDueAt`) est saisie à la validation d'une vente en deux tranches, ou plus tard depuis les créances. Sans échéance, une créance n'est jamais « en retard ». Une relance (`CommercialReminder`) porte une date et une note, et peut viser une commande. Toutes les 60 secondes, un traitement signale une seule fois chaque relance arrivée à sa date et chaque échéance dépassée ([commercial-alerts.worker.ts](../src/modules/sales/infrastructure/commercial-alerts.worker.ts)).

### Tickets de caisse et archives PDF

Une vente donne un seul ticket de caisse, créé quand la commande est entièrement payée, numéroté par jour (`TC-AAAAMMJJ-0001`, heure de Dakar). L'émission d'un devis ou d'une facture conserve une copie du PDF. Voir [tickets de caisse et archives](../../docs/tickets-pos-8370-et-archives.md).

**Références affichées.** Lorsqu'un numéro ou un libellé contient un identifiant technique complet (bon de livraison, reçu, écriture comptable), l'écran et les documents n'en montrent que les huit premiers caractères ; la valeur enregistrée reste complète pour éviter les doublons.

## 4. Trésorerie et dépenses

Une caisse appartient à un magasin. Le solde d'ouverture reprend le montant compté à la fermeture précédente ; un montant différent exige un motif d'au moins 10 caractères, inscrit au journal d'audit. Une session ouverte enregistre son solde initial, les mouvements et le solde de clôture. Les transferts de trésorerie comportent des mouvements opposés. Les opérations de rapprochement associent les règlements aux mouvements admissibles ; elles ne constituent pas un nouvel encaissement client.

Un règlement en espèces entre automatiquement dans la session ouverte du magasin de la commande, dans la même transaction que l'encaissement. S'il n'y a aucune session ouverte, si plusieurs caisses du magasin sont ouvertes ou si la commande couvre plusieurs magasins, le règlement est enregistré et reste dans « Encaissements à rapprocher ». L'écriture comptable vient du règlement : le mouvement de caisse n'est pas comptabilisé une seconde fois.

Une dépense passe par les transitions de création, approbation, paiement, annulation ou remboursement selon son état. Le remboursement est tracé séparément. La caisse et les dépenses ne remplacent pas les écritures de comptabilité.

Sources : [Treasury](../src/modules/treasury), [Expenses](../src/modules/expenses).

## 5. Comptabilité automatique

```mermaid
flowchart LR
 A[Sources métier] --> B[Imputations gérées par le système]
 B --> C[Écriture équilibrée et idempotente]
 C --> D[Balance et états financiers]
 E[Worker automatique] --> B
 F[Périodes générées automatiquement] --> C
```

Les comptes, journaux, classifications et imputations sont créés et entretenus automatiquement. Le système génère l’exercice courant et les périodes manquantes pour les pièces en attente. Le worker traite les opérations métier sans saisie comptable manuelle ; les règles selon les moyens de paiement et catégories de dépenses sont déterministes, avec un compte de charges diverses pour les catégories inconnues. Une écriture comporte des lignes débit/crédit, une date et une période compatible. Le total débit doit être égal au total crédit au centime près. Les écritures postées ne sont pas rééditées arbitrairement ; le mécanisme de contrepassation ajoute une opération traçable.

Sources traitées automatiquement : INVOICE, CREDIT_NOTE, CASH_TRANSFER, PAYMENT, PAYMENT_REVERSAL, CUSTOMER_REFUND, EXPENSE, EXPENSE_REFUND, GOODS_RECEIPT, SUPPLIER_RETURN, CASH_MOVEMENT, CASH_VARIANCE, CASH_SESSION_OPENING, STOCK_PERIODIC_VALUATION, STOCK_OPENING_VALUATION, SUPPLIER_INVOICE, SUPPLIER_PAYMENT, SUPPLIER_PAYMENT_REVERSAL, SUPPLIER_CREDIT, VAT_SETTLEMENT, VAT_PAYMENT. Les sources ne sont pas comptabilisées deux fois. Les échecs sont consignés et réessayés ; une anomalie qui ne peut pas être résolue par le système reste visible au lieu de produire une écriture déséquilibrée.

Une période passée n’est clôturée qu’après traitement de toutes ses pièces, validation des écritures, clôture des périodes précédentes et contrôle d’états complets et équilibrés. La clôture est aussi refusée si le stock cumulé n’a pas de valorisation CMP ou si une session de caisse présente un écart non comptabilisé ; la base de données applique le même verrou que le service. Une période clôturée ne reçoit pas de nouvelles écritures.

**Stock.** Le stock de fin de période est valorisé par inventaire périodique au coût moyen pondéré ([stock-cmp.ts](../src/modules/accounting/domain/stock-cmp.ts)). Une valorisation d'ouverture peut être importée (lots `StockOpeningValuationBatch`, source STOCK_OPENING_VALUATION) ; chaque clôture conserve sa valorisation (`LedgerStockPeriodValuation`, source STOCK_PERIODIC_VALUATION).

**Fournisseurs.** Une facture fournisseur (`SupplierInvoice`) et un règlement fournisseur (`SupplierPayment`, annulable par contrepassation) ont leurs propres pièces et leurs écritures ; les avoirs fournisseurs viennent des retours (SUPPLIER_CREDIT). Un mouvement de caisse générique ne solde pas une dette fournisseur.

**TVA mensuelle.** La TVA nette d'un mois est la TVA collectée moins les avoirs et la TVA déductible ; un crédit négatif est reporté au mois suivant ([vat-position.ts](../src/modules/accounting/domain/vat-position.ts)). La liquidation (`VatSettlement`, VAT_SETTLEMENT) compense le compte 4431 par les comptes récupérables 4452, 4454, 4449 et reporte le crédit ou fixe le montant à payer au 4441. Le paiement de la TVA (`VatPayment`, VAT_PAYMENT) solde la dette. Consultation, exports PDF et Excel : routes `/accounting/vat/monthly*` du module Accounting ; écran `/comptabilite/tva`.

Sources : [Accounting](../src/modules/accounting), [types de sources](../src/modules/accounting/domain/source-types.ts).

## 6. Rapports, notifications et audit

Les créances sont agrégées par commande nette d'avoirs, sans compenser le trop-perçu d'un client avec le solde d'un autre. Les chiffres de vente, de trésorerie et de valorisation ont des bases différentes ; lire les champs `basis` et ne pas assimiler chiffre d'affaires TTC à bénéfice. Les exports CSV sont des vues de rapports. Le tableau de bord et le rapport commercial global appliquent des contrôles administrateur.

Les alertes proviennent d'événements du journal d'audit. Une notification lue par un utilisateur n'est pas lue par tous. Un commercial reçoit les événements de son portefeuille, ses objectifs, ses nouveaux clients, ses relances et ses échéances dépassées ; il ne reçoit pas ceux de ses collègues. Les événements de stock faible sont émis lors du franchissement du seuil prévu par les paramètres ; les transferts concernent les magasins autorisés. Le journal d'audit n'est pas une file de messages distribuée.

Voir [Dashboard](../src/modules/dashboard), [Notifications](../src/modules/notifications), [Audit](../src/modules/audit).
