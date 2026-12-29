# Base de données — dictionnaire Prisma

Référence : [schema.prisma](../prisma/schema.prisma). 83 modèles et 15 énumérations. Les définitions suivantes sont extraites du schéma Prisma versionné, pas d'une introspection de Neon : en cas d'écart, le schéma et les migrations priment. Les migrations complètent ces déclarations par des contraintes et déclencheurs SQL.

Le champ `Product.attributes` (JSON) porte la fiche technique propre à chaque famille de produits (solaire, agricole, plomberie, électricité) ; ajouter une clé n'exige pas de migration.

## Organisation métier

### Identité et accès

| Modèle                | Responsabilité                                                    |
| --------------------- | ----------------------------------------------------------------- |
| `User`                | Compte interne et version de révocation des jetons                |
| `Role`                | Rôle métier                                                       |
| `Permission`          | Permission élémentaire                                            |
| `UserRole`            | Association utilisateur-rôle                                      |
| `RolePermission`      | Association rôle-permission                                       |
| `UserStoreAccess`     | Accès d'un utilisateur à un magasin                               |
| `RefreshSession`      | Session de renouvellement révocable                               |
| `AuthRateLimitBucket` | Compteur persistant de limitation des requêtes d'authentification |

### Catalogue et magasins

| Modèle         | Responsabilité                                 |
| -------------- | ---------------------------------------------- |
| `Store`        | Magasin                                        |
| `Product`      | Référentiel produit                            |
| `Category`     | Catégorie de produit                           |
| `Brand`        | Marque                                         |
| `TaxRegime`    | Régime fiscal                                  |
| `ProductPrice` | Tarif historisé                                |
| `StoreStock`   | Quantité et réservation par magasin et produit |
| `SerialNumber` | Traçabilité des numéros de série               |

### Stocks et inventaires

| Modèle                       | Responsabilité                               |
| ---------------------------- | -------------------------------------------- |
| `StockMovement`              | Journal des variations de stock              |
| `StockTransfer`              | Transfert intermagasins                      |
| `StockTransferLine`          | Produit et quantité transférés               |
| `StockTransferEvent`         | Historique des événements du transfert       |
| `InventorySession`           | Session d'inventaire                         |
| `InventoryLine`              | Comptage par produit                         |
| `StockAlertState`            | État persistant de l'alerte de stock bas     |
| `StockOpeningValuationBatch` | Lot d'import de la valorisation initiale     |
| `StockOpeningValuationLine`  | Valeur initiale d'un produit dans un magasin |

### Achats

| Modèle                 | Responsabilité                     |
| ---------------------- | ---------------------------------- |
| `Supplier`             | Fournisseur                        |
| `PurchaseOrder`        | Commande d'achat                   |
| `PurchaseOrderLine`    | Ligne d'achat                      |
| `GoodsReceipt`         | Réception fournisseur              |
| `GoodsReceiptLine`     | Ligne réceptionnée                 |
| `SupplierReturn`       | Retour fournisseur                 |
| `SupplierReturnLine`   | Ligne retournée                    |
| `SupplierReturnCredit` | Avoir fournisseur                  |
| `SupplierReturnSerial` | Numéro de série retourné           |
| `SupplierInvoice`      | Facture fournisseur archivée       |
| `SupplierPayment`      | Paiement d'une facture fournisseur |

### Ventes

| Modèle               | Responsabilité                             |
| -------------------- | ------------------------------------------ |
| `Customer`           | Client                                     |
| `CustomerRefund`     | Remboursement après un retour client       |
| `Proforma`           | Devis proforma                             |
| `ProformaLine`       | Ligne de devis                             |
| `SalesOrder`         | Commande client                            |
| `SalesOrderLine`     | Ligne de commande                          |
| `DeliveryNote`       | Bon de livraison                           |
| `DeliveryLine`       | Ligne livrée                               |
| `Invoice`            | Facture                                    |
| `InvoiceLine`        | Ligne de facture                           |
| `CreditNote`         | Avoir client                               |
| `CreditNoteLine`     | Ventilation de l'avoir                     |
| `Payment`            | Encaissement                               |
| `PaymentAllocation`  | Affectation à une facture                  |
| `PaymentReversal`    | Contrepassation d'un paiement              |
| `DiscountApproval`   | Trace d'approbation de remise              |
| `DocumentSequence`   | Séquence de documents                      |
| `CashTicket`         | Ticket de caisse conservé (instantané)     |
| `ArchivedSalesPdf`   | Copie PDF d'un devis ou d'une facture émis |
| `CommercialGoal`     | Objectifs mensuels d'un commercial         |
| `CommercialReminder` | Relance d'un client à une date             |

### Finance

| Modèle            | Responsabilité          |
| ----------------- | ----------------------- |
| `CashRegister`    | Caisse                  |
| `CashSession`     | Session de caisse       |
| `CashMovement`    | Mouvement de trésorerie |
| `ExpenseCategory` | Catégorie de dépense    |
| `Expense`         | Dépense                 |

### Comptabilité

| Modèle                           | Responsabilité                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------- |
| `LedgerAccount`                  | Compte comptable                                                                 |
| `LedgerJournal`                  | Journal                                                                          |
| `LedgerPeriod`                   | Période comptable                                                                |
| `LedgerEntry`                    | Écriture                                                                         |
| `LedgerLine`                     | Ligne débit/crédit                                                               |
| `LedgerPostingRule`              | Règle de comptabilisation                                                        |
| `LedgerAccountClassification`    | Classification pour les états financiers                                         |
| `LedgerBankAccount`              | Fonction de rapprochement retirée ; table conservée pour les données historiques |
| `LedgerBankStatement`            | Fonction de rapprochement retirée ; table conservée pour les données historiques |
| `LedgerBankLine`                 | Fonction de rapprochement retirée ; table conservée pour les données historiques |
| `LedgerAutomation`               | Configuration de traitement automatique                                          |
| `LedgerAutomationFailure`        | Échec de comptabilisation suivi                                                  |
| `LedgerStockPeriodValuation`     | Valorisation du stock d'une période                                              |
| `LedgerStockPeriodValuationLine` | Valorisation d'un produit sur une période                                        |
| `VatSettlement`                  | Mois de TVA liquidé                                                              |
| `VatPayment`                     | Versement de TVA                                                                 |

### Services transversaux

| Modèle             | Responsabilité                          |
| ------------------ | --------------------------------------- |
| `AuditLog`         | Journal d'audit                         |
| `IdempotencyKey`   | Déduplication                           |
| `CompanySettings`  | Version immuable des paramètres         |
| `NotificationRead` | Lecture individuelle d'une notification |
| `ImageAsset`       | Fichier image binaire                   |

## Relations, champs et contraintes déclarées

### Store

Magasin.

```prisma
model Store {
  id String @id @default(uuid()) @db.Uuid
  code String @unique @db.VarChar(30)
  name String @db.VarChar(160)
  address String?
  status StoreStatus @default(ACTIVE)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  stocks StoreStock[]
  stockAlertStates StockAlertState[]
  userAccess UserStoreAccess[]
  stocksOut StockMovement[]
  transfersOut StockTransfer[] @relation("TransferOrigin")
  transfersIn StockTransfer[] @relation("TransferDestination")
  receipts GoodsReceipt[]
  inventories InventorySession[]
  deliveries DeliveryLine[]
  salesLines SalesOrderLine[]
  cashRegisters CashRegister[]
  expenses Expense[]
  openingValuations StockOpeningValuationLine[]
}
```

### Product

Référentiel produit.

```prisma
model Product {
  imageAssets ImageAsset[]
  id String @id @default(uuid()) @db.Uuid
  sku String @unique @default(dbgenerated()) @db.VarChar(80)
  name String @db.VarChar(200)
  description String?
  attributes Json? @db.JsonB
  unit String @default("PIECE")
  active Boolean @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  stocks StoreStock[]
  stockAlertStates StockAlertState[]
  categoryId String? @db.Uuid
  brandId String? @db.Uuid
  taxRegimeId String? @db.Uuid
  category Category? @relation(fields:[categoryId],references:[id],onDelete:Restrict)
  brand Brand? @relation(fields:[brandId],references:[id],onDelete:Restrict)
  taxRegime TaxRegime? @relation(fields:[taxRegimeId],references:[id],onDelete:Restrict)
  prices ProductPrice[]
  movements StockMovement[]
  transferLines StockTransferLine[]
  receiptLines GoodsReceiptLine[]
  inventoryLines InventoryLine[]
  proformaLines ProformaLine[]
  salesLines SalesOrderLine[]
  deliveryLines DeliveryLine[]
  invoiceLines InvoiceLine[]
  serials SerialNumber[]
  isSolarPlant Boolean @default(false)
  openingValuations StockOpeningValuationLine[]
  ledgerStockValuations LedgerStockPeriodValuationLine[]
}
```

### StoreStock

Quantité et réservation par magasin et produit.

```prisma
model StoreStock {
  id String @id @default(uuid()) @db.Uuid
  storeId String @db.Uuid
  productId String @db.Uuid
  quantity Decimal @default(0) @db.Decimal(18,3)
  reserved Decimal @default(0) @db.Decimal(18,3)
  physicalRevision Int @default(0)
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  updatedAt DateTime @updatedAt
  @@unique([storeId,productId])
  @@index([productId])
}
```

### StockAlertState

État persistant de l'alerte de stock bas, par magasin et produit.

```prisma
model StockAlertState {
  storeId String @db.Uuid
  productId String @db.Uuid
  active Boolean @default(false)
  severity String? @db.VarChar(20)
  available Decimal @default(0) @db.Decimal(18,3)
  threshold Int @default(5)
  updatedAt DateTime @updatedAt
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  @@id([storeId,productId])
  @@index([active, updatedAt])
}
```

### User

Compte interne et version de révocation des jetons.

```prisma
model User {
  id String @id @default(uuid()) @db.Uuid
  email String @unique @db.VarChar(255)
  fullName String @db.VarChar(180)
  passwordHash String
  status UserStatus @default(ACTIVE)
  tokenVersion Int @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  roles UserRole[]
  stores UserStoreAccess[]
  sessions RefreshSession[]
  auditLogs AuditLog[]
  payments Payment[]
  notificationReads NotificationRead[]
  stockOpeningImports StockOpeningValuationBatch[]
  uploadedSupplierInvoices SupplierInvoice[]
  commercialCustomers Customer[] @relation("CustomerCommercial")
  commercialProformas Proforma[] @relation("ProformaCommercial")
  commercialOrders SalesOrder[] @relation("OrderCommercial")
  commercialInvoices Invoice[] @relation("InvoiceCommercial")
  commercialGoals CommercialGoal[]
  commercialReminders CommercialReminder[]
}
```

### Role

Rôle métier.

```prisma
model Role {
  id String @id @default(uuid()) @db.Uuid
  code String @unique @db.VarChar(60)
  name String @db.VarChar(120)
  users UserRole[]
  permissions RolePermission[]
}
```

### Permission

Permission élémentaire.

```prisma
model Permission {
  id String @id @default(uuid()) @db.Uuid
  code String @unique @db.VarChar(100)
  description String @db.VarChar(200)
  roles RolePermission[]
}
```

### UserRole

Association utilisateur-rôle.

```prisma
model UserRole {
  userId String @db.Uuid
  roleId String @db.Uuid
  user User @relation(fields:[userId],references:[id],onDelete:Cascade)
  role Role @relation(fields:[roleId],references:[id],onDelete:Restrict)
  @@id([userId,roleId])
}
```

### RolePermission

Association rôle-permission.

```prisma
model RolePermission {
  roleId String @db.Uuid
  permissionId String @db.Uuid
  role Role @relation(fields:[roleId],references:[id],onDelete:Cascade)
  permission Permission @relation(fields:[permissionId],references:[id],onDelete:Restrict)
  @@id([roleId,permissionId])
}
```

### UserStoreAccess

Accès d'un utilisateur à un magasin.

```prisma
model UserStoreAccess {
  userId String @db.Uuid
  storeId String @db.Uuid
  user User @relation(fields:[userId],references:[id],onDelete:Cascade)
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  @@id([userId,storeId])
}
```

### RefreshSession

Session de renouvellement révocable.

```prisma
model RefreshSession {
  id String @id @default(uuid()) @db.Uuid
  userId String @db.Uuid
  tokenHash String
  expiresAt DateTime
  revokedAt DateTime?
  createdAt DateTime @default(now())
  user User @relation(fields:[userId],references:[id],onDelete:Cascade)
  @@index([userId])
  @@index([expiresAt])
}
```

### Category

Catégorie de produit.

```prisma
model Category {
  id String @id @default(uuid()) @db.Uuid
  code String @unique
  name String
  parentId String? @db.Uuid
  parent Category? @relation("CategoryTree",fields:[parentId],references:[id])
  children Category[] @relation("CategoryTree")
  products Product[]
}
```

### Brand

Marque.

```prisma
model Brand {
  id String @id @default(uuid()) @db.Uuid
  name String @unique
  products Product[]
}
```

### TaxRegime

Régime fiscal.

```prisma
model TaxRegime {
  id String @id @default(uuid()) @db.Uuid
  code String @unique
  name String
  rate Decimal @db.Decimal(7,4)
  legalBasis String?
  validFrom DateTime?
  validTo DateTime?
  products Product[]
}
```

### ProductPrice

Tarif historisé.

```prisma
model ProductPrice {
  id String @id @default(uuid()) @db.Uuid
  productId String @db.Uuid
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  purchasePrice Decimal? @db.Decimal(18,2)
  salePrice Decimal @db.Decimal(18,2)
  validFrom DateTime @default(now())
  validTo DateTime?
  @@index([productId,validFrom])
}
```

### StockMovement

Journal des variations de stock.

```prisma
model StockMovement {
  id String @id @default(uuid()) @db.Uuid
  storeId String @db.Uuid
  productId String @db.Uuid
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  type MovementType
  quantity Decimal @db.Decimal(18,3)
  referenceType String
  referenceId String @db.Uuid
  operationKey String @unique
  actorId String? @db.Uuid
  reason String?
  createdAt DateTime @default(now())
  @@index([storeId,productId,createdAt])
  @@index([storeId,createdAt])
  @@index([referenceType,referenceId])
}
```

### StockOpeningValuationBatch

Lot d'import de la valorisation initiale du stock.

```prisma
model StockOpeningValuationBatch {
  id String @id @default(uuid()) @db.Uuid
  reference String @unique @db.VarChar(100)
  effectiveAt DateTime @unique @db.Date
  createdBy String @db.Uuid
  creator User @relation(fields:[createdBy],references:[id],onDelete:Restrict)
  createdAt DateTime @default(now())
  lineCount Int
  entryId String? @unique @db.Uuid
  entry LedgerEntry? @relation(fields:[entryId],references:[id],onDelete:Restrict)
  lines StockOpeningValuationLine[]
  periodValuations LedgerStockPeriodValuation[]
}
```

### StockOpeningValuationLine

Quantité et valeur initiales d'un produit dans un magasin.

```prisma
model StockOpeningValuationLine {
  id String @id @default(uuid()) @db.Uuid
  batchId String @db.Uuid
  storeId String @db.Uuid
  productId String @db.Uuid
  quantity Decimal @db.Decimal(18,3)
  totalValue Decimal @db.Decimal(18,2)
  batch StockOpeningValuationBatch @relation(fields:[batchId],references:[id],onDelete:Restrict)
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  @@unique([storeId,productId])
  @@index([batchId])
}
```

### SerialNumber

Traçabilité des numéros de série.

```prisma
model SerialNumber {
  id String @id @default(uuid()) @db.Uuid
  productId String @db.Uuid
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  receiptLineId String? @db.Uuid
  receiptLine GoodsReceiptLine? @relation(fields: [receiptLineId], references: [id], onDelete: Restrict)
  returnSelections SupplierReturnSerial[]
  serial String @unique
  currentStoreId String? @db.Uuid
  status String @default("AVAILABLE")
  createdAt DateTime @default(now())
}
```

### StockTransfer

Transfert intermagasins.

```prisma
model StockTransfer {
  id String @id @default(uuid()) @db.Uuid
  number String @unique
  originId String @db.Uuid
  destinationId String @db.Uuid
  origin Store @relation("TransferOrigin",fields:[originId],references:[id],onDelete:Restrict)
  destination Store @relation("TransferDestination",fields:[destinationId],references:[id],onDelete:Restrict)
  status TransferStatus @default(DRAFT)
  createdById String @db.Uuid
  approvedById String? @db.Uuid
  shippedById String? @db.Uuid
  receivedById String? @db.Uuid
  cancelledById String? @db.Uuid
  closedById String? @db.Uuid
  approvedAt DateTime?
  cancelledAt DateTime?
  closedAt DateTime?
  lines StockTransferLine[]
  events StockTransferEvent[]
  createdAt DateTime @default(now())
  shippedAt DateTime?
  receivedAt DateTime?
  @@index([originId,createdAt])
  @@index([destinationId,createdAt])
}
```

### StockTransferLine

Produit et quantité transférés.

```prisma
model StockTransferLine {
  id String @id @default(uuid()) @db.Uuid
  transferId String @db.Uuid
  productId String @db.Uuid
  transfer StockTransfer @relation(fields:[transferId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
  receivedQuantity Decimal @default(0) @db.Decimal(18,3)
  damagedQuantity Decimal @default(0) @db.Decimal(18,3)
  missingQuantity Decimal @default(0) @db.Decimal(18,3)
  @@unique([transferId,productId])
}
```

### StockTransferEvent

Historique des événements du transfert.

```prisma
model StockTransferEvent {
  id String @id @default(uuid()) @db.Uuid
  transferId String @db.Uuid
  transfer StockTransfer @relation(fields:[transferId],references:[id],onDelete:Restrict)
  actorId String @db.Uuid
  action String @db.VarChar(40)
  operationKey String @unique @db.VarChar(120)
  payload Json?
  createdAt DateTime @default(now())
  @@index([transferId,createdAt])
}
```

### InventorySession

Session d'inventaire.

```prisma
model InventorySession {
  id String @id @default(uuid()) @db.Uuid
  storeId String @db.Uuid
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  status String @default("DRAFT")
  startedAt DateTime @default(now())
  validatedAt DateTime?
  lines InventoryLine[]
  @@index([storeId,startedAt])
}
```

### InventoryLine

Comptage par produit.

```prisma
model InventoryLine {
  id String @id @default(uuid()) @db.Uuid
  sessionId String @db.Uuid
  productId String @db.Uuid
  session InventorySession @relation(fields:[sessionId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  expected Decimal @db.Decimal(18,3)
  expectedStockRevision Int?
  unitCost Decimal? @db.Decimal(18,6)
  costSource InventoryCostSource?
  costEffectiveAt DateTime? @db.Date
  counted Decimal? @db.Decimal(18,3)
  reason String?
  @@unique([sessionId,productId])
}
```

### Supplier

Fournisseur.

```prisma
model Supplier {
  id String @id @default(uuid()) @db.Uuid
  name String
  taxId String?
  phone String?
  email String?
  address String?
  active Boolean @default(true)
  orders PurchaseOrder[]
  invoices SupplierInvoice[]
}
```

### SupplierInvoice

Facture fournisseur archivée : fichier, empreinte SHA-256, montants et TVA.

```prisma
model SupplierInvoice {
  id String @id @default(uuid()) @db.Uuid
  supplierId String @db.Uuid
  supplier Supplier @relation(fields: [supplierId], references: [id], onDelete: Restrict)
  reference String @db.VarChar(100)
  referenceKey String @db.VarChar(300)
  issuedAt DateTime
  amount Decimal? @db.Decimal(18,2)
  amountHt Decimal? @db.Decimal(18,2)
  taxAmount Decimal? @db.Decimal(18,2)
  taxDeductible Boolean @default(false)
  currency String @default("XOF") @db.VarChar(3)
  fileName String @db.VarChar(255)
  mimeType String @default("application/pdf") @db.VarChar(50)
  sizeBytes Int
  sha256 String @db.Char(64)
  data Bytes
  uploadedBy String @db.Uuid
  uploader User @relation(fields: [uploadedBy], references: [id], onDelete: Restrict)
  uploadedByName String @db.VarChar(180)
  uploadedAt DateTime @default(now())
  @@unique([supplierId, sha256])
  @@index([supplierId, referenceKey, issuedAt])
  @@index([supplierId, issuedAt, uploadedAt])
  @@index([issuedAt, taxDeductible])
  payments SupplierPayment[]
}
```

### PurchaseOrder

Commande d'achat.

```prisma
model PurchaseOrder {
  id String @id @default(uuid()) @db.Uuid
  number String @unique
  supplierId String @db.Uuid
  supplier Supplier @relation(fields:[supplierId],references:[id],onDelete:Restrict)
  status OrderStatus @default(DRAFT)
  orderedAt DateTime @default(now())
  lines PurchaseOrderLine[]
  receipts GoodsReceipt[]
}
```

### PurchaseOrderLine

Ligne d'achat.

```prisma
model PurchaseOrderLine {
  id String @id @default(uuid()) @db.Uuid
  orderId String @db.Uuid
  order PurchaseOrder @relation(fields:[orderId],references:[id],onDelete:Restrict)
  productId String @db.Uuid
  quantity Decimal @db.Decimal(18,3)
  unitCost Decimal @db.Decimal(18,2)
}
```

### GoodsReceipt

Réception fournisseur.

```prisma
model GoodsReceipt {
  id String @id @default(uuid()) @db.Uuid
  number String @unique
  purchaseOrderId String? @db.Uuid
  purchaseOrder PurchaseOrder? @relation(fields:[purchaseOrderId],references:[id],onDelete:Restrict)
  storeId String @db.Uuid
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  status ReceiptStatus @default(DRAFT)
  receivedAt DateTime?
  lines GoodsReceiptLine[]
  supplierReturns SupplierReturn[]
  @@index([status, receivedAt])
}
```

### GoodsReceiptLine

Ligne réceptionnée.

```prisma
model GoodsReceiptLine {
  id String @id @default(uuid()) @db.Uuid
  receiptId String @db.Uuid
  productId String @db.Uuid
  receipt GoodsReceipt @relation(fields:[receiptId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
  unitCost Decimal @db.Decimal(18,2)
  returnLines SupplierReturnLine[]
  serialNumbers SerialNumber[]
  @@index([receiptId])
  @@index([productId,receiptId])
}
```

### Customer

Client.

```prisma
model Customer {
  id String @id @default(uuid()) @db.Uuid
  commercialId String? @db.Uuid
  commercial User? @relation("CustomerCommercial", fields: [commercialId], references: [id], onDelete: Restrict)
  name String
  taxId String?
  phone String?
  email String?
  address String?
  createdAt DateTime @default(now())
  proformas Proforma[]
  orders SalesOrder[]
  invoices Invoice[]
  reminders CommercialReminder[]
  @@index([commercialId])
}
```

### CustomerRefund

```prisma
model CustomerRefund {
  id String @id @default(uuid()) @db.Uuid
  creditNoteId String @unique @db.Uuid
  creditNote CreditNote @relation(fields: [creditNoteId], references: [id], onDelete: Restrict)
  orderId String @db.Uuid
  order SalesOrder @relation(fields: [orderId], references: [id], onDelete: Restrict)
  amount Decimal @db.Decimal(18,2)
  method PaymentMethod
  cashMovementId String? @unique @db.Uuid
  cashMovement CashMovement? @relation(fields: [cashMovementId], references: [id], onDelete: Restrict)
  refundedById String @db.Uuid
  createdAt DateTime @default(now())
  @@index([orderId])
  @@index([createdAt])
}
```

### Proforma

Devis proforma.

```prisma
model Proforma {
  companySettingsId String? @db.Uuid
  companySettings CompanySettings? @relation(fields: [companySettingsId], references: [id], onDelete: Restrict)
  id String @id @default(uuid()) @db.Uuid
  commercialId String? @db.Uuid
  commercial User? @relation("ProformaCommercial", fields: [commercialId], references: [id], onDelete: Restrict)
  number String @unique
  customerId String @db.Uuid
  customer Customer @relation(fields:[customerId],references:[id],onDelete:Restrict)
  status DocumentStatus @default(DRAFT)
  issuedAt DateTime?
  expiresAt DateTime?
  total Decimal @default(0) @db.Decimal(18,2)
  lines ProformaLine[]
  salesOrders SalesOrder[]
  createdAt DateTime @default(now())
  @@index([commercialId, createdAt])
}
```

### ProformaLine

Ligne de devis.

```prisma
model ProformaLine {
  id String @id @default(uuid()) @db.Uuid
  proformaId String @db.Uuid
  productId String @db.Uuid
  storeId String @db.Uuid
  proforma Proforma @relation(fields:[proformaId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
  unitPrice Decimal @db.Decimal(18,2)
  discount Decimal @default(0) @db.Decimal(18,2)
  taxRate Decimal @default(0) @db.Decimal(7,4)
  lineTotal Decimal @db.Decimal(18,2)
}
```

### SalesOrder

Commande client.

```prisma
model SalesOrder {
  refunds CustomerRefund[]
  id String @id @default(uuid()) @db.Uuid
  commercialId String? @db.Uuid
  commercial User? @relation("OrderCommercial", fields: [commercialId], references: [id], onDelete: Restrict)
  number String @unique
  customerId String @db.Uuid
  proformaId String? @db.Uuid
  customer Customer @relation(fields:[customerId],references:[id],onDelete:Restrict)
  proforma Proforma? @relation(fields:[proformaId],references:[id],onDelete:Restrict)
  status OrderStatus @default(DRAFT)
  paymentStatus PaymentStatus @default(UNPAID)
  total Decimal @db.Decimal(18,2)
  amountPaid Decimal @default(0) @db.Decimal(18,2)
  paymentDueAt DateTime?
  overdueNotifiedAt DateTime?
  createdAt DateTime @default(now())
  lines SalesOrderLine[]
  deliveries DeliveryNote[]
  payments Payment[]
  invoices Invoice[]
  discounts DiscountApproval[]
  reminders CommercialReminder[]
  @@index([commercialId, createdAt])
  @@index([paymentDueAt])
}
```

### SalesOrderLine

Ligne de commande.

```prisma
model SalesOrderLine {
  id String @id @default(uuid()) @db.Uuid
  orderId String @db.Uuid
  productId String @db.Uuid
  storeId String @db.Uuid
  order SalesOrder @relation(fields:[orderId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
  unitPrice Decimal @db.Decimal(18,2)
  discount Decimal @default(0) @db.Decimal(18,2)
  taxRate Decimal @default(0) @db.Decimal(7,4)
  lineTotal Decimal @db.Decimal(18,2)
}
```

### DeliveryNote

Bon de livraison.

```prisma
model DeliveryNote {
  companySettingsId String? @db.Uuid
  companySettings CompanySettings? @relation(fields: [companySettingsId], references: [id], onDelete: Restrict)
  id String @id @default(uuid()) @db.Uuid
  number String @unique
  orderId String @db.Uuid
  order SalesOrder @relation(fields:[orderId],references:[id],onDelete:Restrict)
  status ReceiptStatus @default(DRAFT)
  deliveredAt DateTime?
  lines DeliveryLine[]
}
```

### DeliveryLine

Ligne livrée.

```prisma
model DeliveryLine {
  id String @id @default(uuid()) @db.Uuid
  deliveryId String @db.Uuid
  productId String @db.Uuid
  storeId String @db.Uuid
  delivery DeliveryNote @relation(fields:[deliveryId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  store Store @relation(fields:[storeId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
}
```

### Invoice

Facture.

```prisma
model Invoice {
  companySettingsId String? @db.Uuid
  companySettings CompanySettings? @relation(fields: [companySettingsId], references: [id], onDelete: Restrict)
  id String @id @default(uuid()) @db.Uuid
  commercialId String? @db.Uuid
  commercial User? @relation("InvoiceCommercial", fields: [commercialId], references: [id], onDelete: Restrict)
  number String @unique
  customerId String @db.Uuid
  orderId String? @db.Uuid
  customer Customer @relation(fields:[customerId],references:[id],onDelete:Restrict)
  order SalesOrder? @relation(fields:[orderId],references:[id],onDelete:Restrict)
  status InvoiceStatus @default(DRAFT)
  issuedAt DateTime?
  totalHt Decimal @db.Decimal(18,2)
  totalTax Decimal @db.Decimal(18,2)
  totalTtc Decimal @db.Decimal(18,2)
  lines InvoiceLine[]
  creditNotes CreditNote[]
  allocations PaymentAllocation[]
  @@index([status, issuedAt])
  @@index([commercialId, issuedAt])
}
```

### InvoiceLine

Ligne de facture.

```prisma
model InvoiceLine {
  id String @id @default(uuid()) @db.Uuid
  invoiceId String @db.Uuid
  productId String @db.Uuid
  invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  quantity Decimal @db.Decimal(18,3)
  unitPrice Decimal @db.Decimal(18,2)
  discount Decimal @default(0) @db.Decimal(18,2)
  taxRate Decimal @db.Decimal(7,4)
  taxAmount Decimal @db.Decimal(18,2)
  lineTotal Decimal @db.Decimal(18,2)
  creditLines CreditNoteLine[]
}
```

### CreditNote

Avoir client.

```prisma
model CreditNote {
  id String @id @default(uuid()) @db.Uuid
  number String @unique
  operationKey String? @unique @db.Uuid
  invoiceId String @db.Uuid
  invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
  amount Decimal @db.Decimal(18,2)
  reason String
  issuedAt DateTime?
  netAmount Decimal? @db.Decimal(18,2)
  taxAmount Decimal? @db.Decimal(18,2)
  lines CreditNoteLine[]
  refund CustomerRefund?
  @@index([issuedAt])
}
```

### Payment

Encaissement.

```prisma
model Payment {
  companySettingsId String? @db.Uuid
  companySettings CompanySettings? @relation(fields: [companySettingsId], references: [id], onDelete: Restrict)
  id String @id @default(uuid()) @db.Uuid
  orderId String @db.Uuid
  order SalesOrder @relation(fields:[orderId],references:[id],onDelete:Restrict)
  receivedById String @db.Uuid
  receivedBy User @relation(fields:[receivedById],references:[id],onDelete:Restrict)
  installmentNumber Int
  amount Decimal @db.Decimal(18,2)
  method PaymentMethod
  externalReference String?
  idempotencyKey String @unique
  receivedAt DateTime @default(now())
  allocations PaymentAllocation[]
  reversals PaymentReversal[]
  cashMovement CashMovement?
  @@unique([orderId,installmentNumber])
  @@index([receivedAt])
}
```

### PaymentAllocation

Affectation à une facture.

```prisma
model PaymentAllocation {
  id String @id @default(uuid()) @db.Uuid
  paymentId String @db.Uuid
  invoiceId String @db.Uuid
  payment Payment @relation(fields:[paymentId],references:[id],onDelete:Restrict)
  invoice Invoice @relation(fields:[invoiceId],references:[id],onDelete:Restrict)
  amount Decimal @db.Decimal(18,2)
  @@unique([paymentId,invoiceId])
}
```

### PaymentReversal

Contrepassation d'un paiement.

```prisma
model PaymentReversal {
  id String @id @default(uuid()) @db.Uuid
  paymentId String @db.Uuid
  payment Payment @relation(fields:[paymentId],references:[id],onDelete:Restrict)
  amount Decimal @db.Decimal(18,2)
  reason String
  createdAt DateTime @default(now())
  @@index([paymentId])
  @@index([createdAt])
}
```

### DiscountApproval

Trace d'approbation de remise.

```prisma
model DiscountApproval {
  id String @id @default(uuid()) @db.Uuid
  orderId String @db.Uuid
  order SalesOrder @relation(fields:[orderId],references:[id],onDelete:Restrict)
  type DiscountType
  value Decimal @db.Decimal(18,2)
  reason String?
  approvedById String? @db.Uuid
  approvedAt DateTime?
}
```

### DocumentSequence

Séquence de documents.

```prisma
model DocumentSequence {
  id String @id @default(uuid()) @db.Uuid
  type String
  period String
  nextNumber Int @default(1)
  @@unique([type,period])
}
```

### AuditLog

Journal d'audit.

```prisma
model AuditLog {
  id String @id @default(uuid()) @db.Uuid
  actorId String? @db.Uuid
  actor User? @relation(fields:[actorId],references:[id],onDelete:SetNull)
  action String
  entityType String
  entityId String
  storeId String? @db.Uuid
  payload Json?
  createdAt DateTime @default(now())
  latitude Float?
  longitude Float?
  positionAccuracy Float?
  notificationReads NotificationRead[]
  @@index([entityType,entityId,createdAt])
  @@index([createdAt, id])
  @@index([actorId, createdAt, id])
  @@index([storeId, createdAt, id])
}
```

### IdempotencyKey

Déduplication.

```prisma
model IdempotencyKey {
  key String @id
  operation String
  response Json?
  createdAt DateTime @default(now())
}
```

### CashRegister

Caisse.

```prisma
model CashRegister {
  id String @id @default(uuid()) @db.Uuid
  storeId String @db.Uuid
  name String @db.VarChar(100)
  store Store @relation(fields: [storeId], references: [id], onDelete: Restrict)
  sessions CashSession[]
  @@unique([storeId, name])
}
```

### CashSession

Session de caisse.

```prisma
model CashSession {
  id String @id @default(uuid()) @db.Uuid
  registerId String @db.Uuid
  register CashRegister @relation(fields: [registerId], references: [id], onDelete: Restrict)
  opening Decimal @db.Decimal(18,2)
  openedBy String @db.Uuid
  openedAt DateTime @default(now())
  closedAt DateTime?
  closedBy String? @db.Uuid
  counted Decimal? @db.Decimal(18,2)
  expected Decimal? @db.Decimal(18,2)
  movements CashMovement[]
  @@index([registerId, closedAt])
}
```

### CashMovement

Mouvement de trésorerie.

```prisma
model CashMovement {
  customerRefund CustomerRefund?
  id String @id @default(uuid()) @db.Uuid
  sessionId String @db.Uuid
  session CashSession @relation(fields: [sessionId], references: [id], onDelete: Restrict)
  amount Decimal @db.Decimal(18,2)
  reason String @db.VarChar(200)
  expensePayment Expense? @relation("ExpensePayment")
  expenseRefund Expense? @relation("ExpenseRefund")
  transferKey String? @db.Uuid
  reversalOfId String? @unique @db.Uuid
  reversalOf CashMovement? @relation("CashReversal", fields: [reversalOfId], references: [id], onDelete: Restrict)
  reversal CashMovement? @relation("CashReversal")
  paymentId String? @unique @db.Uuid
  payment Payment? @relation(fields: [paymentId], references: [id], onDelete: Restrict)
  operationKey String @unique @db.Uuid
  actorId String @db.Uuid
  createdAt DateTime @default(now())
  @@index([sessionId, createdAt])
  @@index([transferKey])
  @@index([createdAt])
  supplierPayment SupplierPayment? @relation("SupplierPaymentOut")
  supplierPaymentReversal SupplierPayment? @relation("SupplierPaymentBack")
}
```

### ExpenseCategory

Catégorie de dépense.

```prisma
model ExpenseCategory {
  id String @id @default(uuid()) @db.Uuid
  name String @unique @db.VarChar(100)
  expenses Expense[]
}
```

### Expense

Dépense.

```prisma
model Expense {
  id String @id @default(uuid()) @db.Uuid
  storeId String @db.Uuid
  store Store @relation(fields: [storeId], references: [id], onDelete: Restrict)
  categoryId String @db.Uuid
  category ExpenseCategory @relation(fields: [categoryId], references: [id], onDelete: Restrict)
  description String @db.VarChar(500)
  amount Decimal @db.Decimal(18,2)
  status ExpenseStatus @default(DRAFT)
  operationKey String @unique @db.Uuid
  createdBy String @db.Uuid
  createdAt DateTime @default(now())
  approvedAt DateTime?
  approvedBy String? @db.Uuid
  paidAt DateTime?
  paidBy String? @db.Uuid
  method PaymentMethod?
  reference String? @db.VarChar(200)
  cashMovementId String? @unique @db.Uuid
  cashMovement CashMovement? @relation("ExpensePayment", fields: [cashMovementId], references: [id], onDelete: Restrict)
  refundMovementId String? @unique @db.Uuid
  refundMovement CashMovement? @relation("ExpenseRefund", fields: [refundMovementId], references: [id], onDelete: Restrict)
  endedAt DateTime?
  endedBy String? @db.Uuid
  endReason String? @db.VarChar(500)
  @@index([storeId, status, createdAt])
  @@index([categoryId])
  @@index([status, paidAt])
  @@index([status, endedAt])
  taxAmount Decimal @default(0) @db.Decimal(18,2)
}
```

### SupplierReturn

Retour fournisseur.

```prisma
model SupplierReturn {
  id String @id @default(uuid()) @db.Uuid
  receiptId String @db.Uuid
  receipt GoodsReceipt @relation(fields: [receiptId], references: [id], onDelete: Restrict)
  operationKey String @unique @db.Uuid
  reason String @db.VarChar(500)
  status SupplierReturnStatus @default(DRAFT)
  total Decimal @db.Decimal(18,2)
  createdBy String @db.Uuid
  createdAt DateTime @default(now())
  confirmedBy String? @db.Uuid
  confirmedAt DateTime?
  cancelledBy String? @db.Uuid
  cancelledAt DateTime?
  cancellationReason String? @db.VarChar(500)
  lines SupplierReturnLine[]
  credit SupplierReturnCredit?
  @@index([receiptId, status])
  @@index([createdAt])
  @@index([status, confirmedAt])
}
```

### SupplierReturnLine

Ligne retournée.

```prisma
model SupplierReturnLine {
  id String @id @default(uuid()) @db.Uuid
  returnId String @db.Uuid
  supplierReturn SupplierReturn @relation(fields: [returnId], references: [id], onDelete: Restrict)
  receiptLineId String @db.Uuid
  receiptLine GoodsReceiptLine @relation(fields: [receiptLineId], references: [id], onDelete: Restrict)
  quantity Decimal @db.Decimal(18,3)
  unitCost Decimal @db.Decimal(18,2)
  total Decimal @db.Decimal(18,2)
  serials SupplierReturnSerial[]
  @@unique([returnId, receiptLineId])
  @@index([receiptLineId])
  @@index([receiptLineId,returnId])
}
```

### SupplierReturnCredit

Avoir fournisseur.

```prisma
model SupplierReturnCredit {
  id String @id @default(uuid()) @db.Uuid
  returnId String @unique @db.Uuid
  supplierReturn SupplierReturn @relation(fields: [returnId], references: [id], onDelete: Restrict)
  reference String @db.VarChar(100)
  supplierId String @db.Uuid
  amount Decimal @db.Decimal(18,2)
  recordedBy String @db.Uuid
  recordedAt DateTime @default(now())
  @@unique([supplierId, reference])
  taxAmount Decimal @default(0) @db.Decimal(18,2)
}
```

### SupplierReturnSerial

Numéro de série retourné.

```prisma
model SupplierReturnSerial {
  returnLineId String @db.Uuid
  serialId String @db.Uuid
  returnLine SupplierReturnLine @relation(fields: [returnLineId], references: [id], onDelete: Restrict)
  serial SerialNumber @relation(fields: [serialId], references: [id], onDelete: Restrict)
  @@id([returnLineId, serialId])
  @@index([serialId])
}
```

### LedgerAccount

Compte comptable.

```prisma
model LedgerAccount {
  id String @id @default(uuid()) @db.Uuid
  code String @unique @db.VarChar(30)
  name String @db.VarChar(160)
  lines LedgerLine[]
  classification LedgerAccountClassification?
  bankAccount LedgerBankAccount?
  debitRules LedgerPostingRule[] @relation("RuleDebit")
  creditRules LedgerPostingRule[] @relation("RuleCredit")
  taxRules LedgerPostingRule[] @relation("RuleTax")
}
```

### LedgerJournal

Journal.

```prisma
model LedgerJournal {
  id String @id @default(uuid()) @db.Uuid
  code String @unique @db.VarChar(30)
  name String @db.VarChar(160)
  entries LedgerEntry[]
  postingRules LedgerPostingRule[]
}
```

### LedgerPeriod

Période comptable.

```prisma
model LedgerPeriod {
  id String @id @default(uuid()) @db.Uuid
  name String @unique @db.VarChar(100)
  startsAt DateTime @db.Date
  endsAt DateTime @db.Date
  closedAt DateTime?
  closedBy String? @db.Uuid
  automation LedgerAutomation?
  entries LedgerEntry[]
  stockValuation LedgerStockPeriodValuation?
}
```

### LedgerEntry

Écriture.

```prisma
model LedgerEntry {
  id String @id @default(uuid()) @db.Uuid
  journalId String @db.Uuid
  journal LedgerJournal @relation(fields: [journalId], references: [id], onDelete: Restrict)
  periodId String @db.Uuid
  period LedgerPeriod @relation(fields: [periodId], references: [id], onDelete: Restrict)
  date DateTime @db.Date
  description String @db.VarChar(500)
  operationKey String @unique @db.Uuid
  actorId String @db.Uuid
  createdAt DateTime @default(now())
  postedAt DateTime?
  reversalOfId String? @unique @db.Uuid
  reversalOf LedgerEntry? @relation("LedgerReversal", fields: [reversalOfId], references: [id], onDelete: Restrict)
  reversal LedgerEntry? @relation("LedgerReversal")
  sourceType String? @db.VarChar(40)
  sourceId String? @db.Uuid
  lines LedgerLine[]
  stockValuation LedgerStockPeriodValuation?
  stockOpeningValuation StockOpeningValuationBatch?
  @@unique([sourceType, sourceId])
  @@index([periodId, date, id])
  @@index([journalId, date])
}
```

### LedgerStockPeriodValuation

Valorisation du stock d'une période comptable : stock initial, achats, retours et stock final.

```prisma
model LedgerStockPeriodValuation {
  id String @id @default(uuid()) @db.Uuid
  periodId String @unique @db.Uuid
  openingBatchId String? @db.Uuid
  openingBatch StockOpeningValuationBatch? @relation(fields:[openingBatchId],references:[id],onDelete:Restrict)
  entryId String? @unique @db.Uuid
  openingValue Decimal @db.Decimal(18,2)
  purchaseValue Decimal @db.Decimal(18,2)
  returnValue Decimal @db.Decimal(18,2)
  closingValue Decimal @db.Decimal(18,2)
  adjustment Decimal @db.Decimal(18,2)
  lineCount Int
  createdAt DateTime @default(now())
  period LedgerPeriod @relation(fields:[periodId],references:[id],onDelete:Restrict)
  entry LedgerEntry? @relation(fields:[entryId],references:[id],onDelete:Restrict)
  lines LedgerStockPeriodValuationLine[]
}
```

### LedgerStockPeriodValuationLine

Valorisation d'un produit sur une période, au coût moyen pondéré.

```prisma
model LedgerStockPeriodValuationLine {
  id String @id @default(uuid()) @db.Uuid
  valuationId String @db.Uuid
  productId String @db.Uuid
  openingQuantity Decimal @db.Decimal(18,3)
  openingValue Decimal @db.Decimal(18,2)
  purchaseQuantity Decimal @db.Decimal(18,3)
  purchaseValue Decimal @db.Decimal(18,2)
  returnQuantity Decimal @db.Decimal(18,3)
  returnValue Decimal @db.Decimal(18,2)
  closingQuantity Decimal @db.Decimal(18,3)
  averageCost Decimal @db.Decimal(18,6)
  closingValue Decimal @db.Decimal(18,2)
  valuation LedgerStockPeriodValuation @relation(fields:[valuationId],references:[id],onDelete:Restrict)
  product Product @relation(fields:[productId],references:[id],onDelete:Restrict)
  @@unique([valuationId,productId])
  @@index([productId])
}
```

### LedgerLine

Ligne débit/crédit.

```prisma
model LedgerLine {
  id String @id @default(uuid()) @db.Uuid
  entryId String @db.Uuid
  entry LedgerEntry @relation(fields: [entryId], references: [id], onDelete: Restrict)
  accountId String @db.Uuid
  account LedgerAccount @relation(fields: [accountId], references: [id], onDelete: Restrict)
  debit Decimal @db.Decimal(18,2)
  credit Decimal @db.Decimal(18,2)
  bankMatch LedgerBankLine?
  @@index([entryId])
  @@index([accountId])
}
```

### LedgerPostingRule

Règle de comptabilisation.

```prisma
model LedgerPostingRule {
  key String @id @db.VarChar(120)
  journalId String @db.Uuid
  journal LedgerJournal @relation(fields: [journalId], references: [id], onDelete: Restrict)
  debitAccountId String @db.Uuid
  debitAccount LedgerAccount @relation("RuleDebit", fields: [debitAccountId], references: [id], onDelete: Restrict)
  creditAccountId String @db.Uuid
  creditAccount LedgerAccount @relation("RuleCredit", fields: [creditAccountId], references: [id], onDelete: Restrict)
  taxAccountId String? @db.Uuid
  taxAccount LedgerAccount? @relation("RuleTax", fields: [taxAccountId], references: [id], onDelete: Restrict)
  updatedAt DateTime @updatedAt
}
```

### LedgerAccountClassification

Classification pour les états financiers.

```prisma
model LedgerAccountClassification {
  accountId String @id @db.Uuid
  account LedgerAccount @relation(fields: [accountId], references: [id], onDelete: Restrict)
  category LedgerAccountClass
  classifiedBy String @db.Uuid
  classifiedAt DateTime @default(now())
}
```

### LedgerBankAccount

Compte bancaire.

```prisma
model LedgerBankAccount {
  id String @id @default(uuid()) @db.Uuid
  accountId String @unique @db.Uuid
  account LedgerAccount @relation(fields: [accountId], references: [id], onDelete: Restrict)
  name String @db.VarChar(160)
  revision Int @default(0)
  statements LedgerBankStatement[]
}
```

### LedgerBankStatement

Relevé bancaire.

```prisma
model LedgerBankStatement {
  id String @id @default(uuid()) @db.Uuid
  bankAccountId String @db.Uuid
  bankAccount LedgerBankAccount @relation(fields: [bankAccountId], references: [id], onDelete: Restrict)
  reference String @db.VarChar(100)
  startsAt DateTime @db.Date
  endsAt DateTime @db.Date
  opening Decimal @db.Decimal(18,2)
  closing Decimal @db.Decimal(18,2)
  createdBy String @db.Uuid
  createdAt DateTime @default(now())
  closedBy String? @db.Uuid
  closedAt DateTime?
  lines LedgerBankLine[]
  @@unique([bankAccountId, reference])
  @@index([bankAccountId, startsAt, endsAt])
}
```

### LedgerBankLine

Ligne bancaire rapprochable.

```prisma
model LedgerBankLine {
  id String @id @default(uuid()) @db.Uuid
  statementId String @db.Uuid
  statement LedgerBankStatement @relation(fields: [statementId], references: [id], onDelete: Restrict)
  reference String @db.VarChar(100)
  date DateTime @db.Date
  description String @db.VarChar(500)
  amount Decimal @db.Decimal(18,2)
  ledgerLineId String? @unique @db.Uuid
  ledgerLine LedgerLine? @relation(fields: [ledgerLineId], references: [id], onDelete: Restrict)
  matchedBy String? @db.Uuid
  matchedAt DateTime?
  @@unique([statementId, reference])
  @@index([statementId, date])
}
```

### LedgerAutomation

Configuration de traitement automatique.

```prisma
model LedgerAutomation {
  periodId String @id @db.Uuid
  period LedgerPeriod @relation(fields: [periodId], references: [id], onDelete: Restrict)
  enabled Boolean @default(false)
  actorId String @db.Uuid
  revision Int @default(0)
  updatedAt DateTime @updatedAt
  failures LedgerAutomationFailure[]
}
```

### LedgerAutomationFailure

Échec de comptabilisation suivi.

```prisma
model LedgerAutomationFailure {
  periodId String @db.Uuid
  automation LedgerAutomation @relation(fields: [periodId], references: [periodId], onDelete: Restrict)
  sourceType String @db.VarChar(40)
  sourceId String @db.Uuid
  attempts Int @default(1)
  lastError String @db.VarChar(500)
  nextAttemptAt DateTime
  updatedAt DateTime @updatedAt
  @@id([periodId, sourceType, sourceId])
  @@index([periodId, nextAttemptAt])
}
```

### CreditNoteLine

Ventilation de l'avoir.

```prisma
model CreditNoteLine {
  id String @id @default(uuid()) @db.Uuid
  creditNoteId String @db.Uuid
  creditNote CreditNote @relation(fields: [creditNoteId], references: [id], onDelete: Restrict)
  invoiceLineId String @db.Uuid
  invoiceLine InvoiceLine @relation(fields: [invoiceLineId], references: [id], onDelete: Restrict)
  netAmount Decimal @db.Decimal(18,2)
  taxAmount Decimal @db.Decimal(18,2)
  quantity Decimal? @db.Decimal(18,3)
  @@unique([creditNoteId, invoiceLineId])
  @@index([invoiceLineId])
}
```

### AuthRateLimitBucket

Compteur persistant de limitation des requêtes d'authentification.

```prisma
model AuthRateLimitBucket {
  key String @id @db.VarChar(64)
  count Int
  expiresAt DateTime
  @@index([expiresAt])
}
```

### CompanySettings

Version immuable des paramètres.

```prisma
model CompanySettings {
  proformas Proforma[]
  invoices Invoice[]
  deliveries DeliveryNote[]
  payments Payment[]
  id String @id @default(uuid()) @db.Uuid
  revision Int @unique
  legalName String @db.VarChar(180)
  tradeName String @db.VarChar(180)
  taxId String @db.VarChar(80)
  registrationNumber String @db.VarChar(100)
  legalForm String @db.VarChar(100)
  shareCapital String @default("") @db.VarChar(20)
  address String @db.VarChar(500)
  phone String @db.VarChar(60)
  additionalPhones String[] @default([])
  email String @db.VarChar(254)
  website String @db.VarChar(300)
  logoUrl String @db.VarChar(500)
  stampUrl String @db.VarChar(500)
  signatureUrl String @db.VarChar(500)
  bankName String @db.VarChar(180)
  bankAccount String @db.VarChar(180)
  documentFooter String @db.VarChar(500)
  timeZone String @default("Africa/Dakar") @db.VarChar(80)
  defaultTaxRate Decimal @default(18) @db.Decimal(7,4)
  notificationsEnabled Boolean @default(true)
  lowStockThreshold Int @default(5)
  createdAt DateTime @default(now())
}
```

### NotificationRead

Lecture individuelle d'une notification.

```prisma
model NotificationRead {
  userId String @db.Uuid
  auditId String @db.Uuid
  readAt DateTime @default(now())
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  audit AuditLog @relation(fields: [auditId], references: [id], onDelete: Restrict)
  @@id([userId, auditId])
  @@index([auditId])
}
```

### ImageAsset

Fichier image binaire.

```prisma
model ImageAsset {
  id String @id @default(uuid()) @db.Uuid
  kind String @db.VarChar(20)
  productId String? @db.Uuid
  product Product? @relation(fields: [productId], references: [id], onDelete: Restrict)
  mimeType String @db.VarChar(20)
  data Bytes
  createdAt DateTime @default(now())
  @@index([productId, createdAt, id])
}
```

### SupplierPayment

Paiement d'une facture fournisseur, avec sa contrepassation éventuelle.

```prisma
model SupplierPayment {
  id String @id @default(uuid()) @db.Uuid
  invoiceId String @db.Uuid
  invoice SupplierInvoice @relation(fields: [invoiceId], references: [id], onDelete: Restrict)
  amount Decimal @db.Decimal(18,2)
  method PaymentMethod
  reference String? @db.VarChar(200)
  operationKey String @unique @db.Uuid
  paidAt DateTime @default(now())
  paidBy String @db.Uuid
  cashMovementId String? @unique @db.Uuid
  cashMovement CashMovement? @relation("SupplierPaymentOut", fields: [cashMovementId], references: [id], onDelete: Restrict)
  reversedAt DateTime?
  reversedBy String? @db.Uuid
  reversalReason String? @db.VarChar(500)
  reversalMovementId String? @unique @db.Uuid
  reversalMovement CashMovement? @relation("SupplierPaymentBack", fields: [reversalMovementId], references: [id], onDelete: Restrict)
  @@index([invoiceId])
  @@index([paidAt])
}
```

### VatSettlement

Mois de TVA déjà liquidé.

```prisma
model VatSettlement {
  id String @id @default(uuid()) @db.Uuid
  month DateTime @unique @db.Date
  createdAt DateTime @default(now())
}
```

### VatPayment

Versement de TVA à l'administration fiscale.

```prisma
model VatPayment {
  id String @id @default(uuid()) @db.Uuid
  amount Decimal @db.Decimal(18,2)
  method PaymentMethod
  reference String @db.VarChar(200)
  operationKey String @unique @db.Uuid
  paidAt DateTime @default(now())
  paidBy String @db.Uuid
  @@index([paidAt])
}
```

### CashTicket

Ticket de caisse d'une commande, d'une facture ou d'un règlement : numéro du jour et instantané des données.

```prisma
model CashTicket {
  id String @id @default(uuid()) @db.Uuid
  sourceType String
  sourceId String @db.Uuid
  businessDate String @db.VarChar(10)
  sequence Int
  number String @unique
  storeIds String[] @db.Uuid
  snapshot Json
  createdAt DateTime @default(now())
  @@unique([sourceType, sourceId])
  @@unique([businessDate, sequence])
  @@index([businessDate, createdAt])
}
```

### ArchivedSalesPdf

Copie PDF conservée à l'émission d'un devis ou d'une facture.

```prisma
model ArchivedSalesPdf {
  id String @id @default(uuid()) @db.Uuid
  kind String
  sourceId String @db.Uuid
  number String
  storeIds String[] @db.Uuid
  content Bytes
  createdAt DateTime @default(now())
  @@unique([kind, sourceId])
  @@index([createdAt])
}
```

### CommercialGoal

Objectifs mensuels d'un commercial ; `month` est le premier jour du mois et 0 signifie « aucun objectif ».

```prisma
model CommercialGoal {
  id String @id @default(uuid()) @db.Uuid
  commercialId String @db.Uuid
  commercial User @relation(fields: [commercialId], references: [id], onDelete: Restrict)
  month DateTime @db.Date
  revenueTarget Decimal @default(0) @db.Decimal(18,2)
  ordersTarget Int @default(0)
  collectionTarget Decimal @default(0) @db.Decimal(18,2)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([commercialId, month])
}
```

### CommercialReminder

Relance d'un client. `notifiedAt` évite de signaler deux fois la même relance.

```prisma
model CommercialReminder {
  id String @id @default(uuid()) @db.Uuid
  commercialId String @db.Uuid
  commercial User @relation(fields: [commercialId], references: [id], onDelete: Restrict)
  customerId String @db.Uuid
  customer Customer @relation(fields: [customerId], references: [id], onDelete: Restrict)
  orderId String? @db.Uuid
  order SalesOrder? @relation(fields: [orderId], references: [id], onDelete: Restrict)
  dueAt DateTime
  note String @db.VarChar(500)
  completedAt DateTime?
  notifiedAt DateTime?
  createdAt DateTime @default(now())
  @@index([commercialId, dueAt])
  @@index([customerId])
}
```

## Énumérations

```prisma
enum StoreStatus {
  ACTIVE
  INACTIVE
}
```

```prisma
enum UserStatus {
  ACTIVE
  DISABLED
}
```

```prisma
enum MovementType {
  RECEIPT
  DELIVERY
  TRANSFER_OUT
  TRANSFER_IN
  INVENTORY_ADJUSTMENT
  RETURN_IN
  RETURN_OUT
  SITE_CONSUMPTION
  DAMAGE
  LOSS
}
```

```prisma
enum DocumentStatus {
  DRAFT
  ISSUED
  ACCEPTED
  CANCELLED
  EXPIRED
}
```

```prisma
enum OrderStatus {
  DRAFT
  CONFIRMED
  PARTIALLY_DELIVERED
  DELIVERED
  CANCELLED
}
```

```prisma
enum TransferStatus {
  DRAFT
  APPROVED
  SHIPPED
  RECEIVED
  CLOSED_WITH_DISCREPANCY
  CANCELLED
}
```

```prisma
enum ReceiptStatus {
  DRAFT
  CONFIRMED
  CANCELLED
}
```

```prisma
enum PaymentStatus {
  UNPAID
  PARTIALLY_PAID
  PAID
}
```

```prisma
enum PaymentMethod {
  CASH
  BANK_TRANSFER
  CHEQUE
  MOBILE_MONEY
  OTHER
}
```

```prisma
enum InvoiceStatus {
  DRAFT
  ISSUED
  CANCELLED
}
```

```prisma
enum DiscountType {
  PERCENTAGE
  FIXED_AMOUNT
}
```

```prisma
enum InventoryCostSource {
  PERIOD_CMP
  CURRENT_CMP
  OPENING_IMPORT
}
```

```prisma
enum ExpenseStatus {
  DRAFT
  APPROVED
  PAID
  CANCELLED
  REFUNDED
}
```

```prisma
enum SupplierReturnStatus {
  DRAFT
  CONFIRMED
  CANCELLED
}
```

```prisma
enum LedgerAccountClass {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}
```

## Migrations versionnées

Les fichiers SQL sont la source de vérité des contraintes supplémentaires. Ne jamais régénérer une migration déjà appliquée. Un dossier de migration sans fichier `migration.sql` n'est pas une migration : ne pas le créer à la main.

- [20261112_initial](../prisma/migrations/20261112_initial/migration.sql)
- [20261112_integrity_constraints](../prisma/migrations/20261112_integrity_constraints/migration.sql)
- [20261116_price_period_integrity](../prisma/migrations/20261116_price_period_integrity/migration.sql)
- [20261119_invoice_order_uniqueness](../prisma/migrations/20261119_invoice_order_uniqueness/migration.sql)
- [20261119_sales_order_conversion](../prisma/migrations/20261119_sales_order_conversion/migration.sql)
- [20261119_sales_permissions](../prisma/migrations/20261119_sales_permissions/migration.sql)
- [20261119_two_internal_roles](../prisma/migrations/20261119_two_internal_roles/migration.sql)
- [20261124_treasury](../prisma/migrations/20261124_treasury/migration.sql)
- [20261124_treasury_operations](../prisma/migrations/20261124_treasury_operations/migration.sql)
- [20261125_expenses](../prisma/migrations/20261125_expenses/migration.sql)
- [20261125_supplier_returns](../prisma/migrations/20261125_supplier_returns/migration.sql)
- [20261126_supplier_return_serials](../prisma/migrations/20261126_supplier_return_serials/migration.sql)
- [20261127_accounting](../prisma/migrations/20261127_accounting/migration.sql)
- [20261128_accounting_sources](../prisma/migrations/20261128_accounting_sources/migration.sql)
- [20261129_ledger_integrity](../prisma/migrations/20261129_ledger_integrity/migration.sql)
- [20261130_ledger_concurrency](../prisma/migrations/20261130_ledger_concurrency/migration.sql)
- [20261201_ledger_statements](../prisma/migrations/20261201_ledger_statements/migration.sql)
- [20261202_bank_reconciliation](../prisma/migrations/20261202_bank_reconciliation/migration.sql)
- [20261203_ledger_automation](../prisma/migrations/20261203_ledger_automation/migration.sql)
- [20261204_credit_note_tax](../prisma/migrations/20261204_credit_note_tax/migration.sql)
- [20261205_credit_integrity_security](../prisma/migrations/20261205_credit_integrity_security/migration.sql)
- [20261206_auth_rate_limit](../prisma/migrations/20261206_auth_rate_limit/migration.sql)
- [20261207_audit_append_only](../prisma/migrations/20261207_audit_append_only/migration.sql)
- [20261208_ledger_source_security](../prisma/migrations/20261208_ledger_source_security/migration.sql)
- [20261209_company_settings_notifications](../prisma/migrations/20261209_company_settings_notifications/migration.sql)
- [20261210_company_document_snapshot_stock_alert](../prisma/migrations/20261210_company_document_snapshot_stock_alert/migration.sql)
- [20261211_uploaded_images](../prisma/migrations/20261211_uploaded_images/migration.sql)
- [20261212_company_timezone](../prisma/migrations/20261212_company_timezone/migration.sql)
- [20261213_stock_integrity_revision](../prisma/migrations/20261213_stock_integrity_revision/migration.sql)
- [20261214_seed_company_identity](../prisma/migrations/20261214_seed_company_identity/migration.sql)
- [20261215_ledger_source_query_indexes](../prisma/migrations/20261215_ledger_source_query_indexes/migration.sql)
- [20261216_ledger_closure_coverage_guard](../prisma/migrations/20261216_ledger_closure_coverage_guard/migration.sql)
- [20261217_accounting_cash_variance](../prisma/migrations/20261217_accounting_cash_variance/migration.sql)
- [20261218_accounting_stock_cmp](../prisma/migrations/20261218_accounting_stock_cmp/migration.sql)
- [20261219_accounting_opening_valuation_source](../prisma/migrations/20261219_accounting_opening_valuation_source/migration.sql)
- [20261220_supplier_invoice_archive](../prisma/migrations/20261220_supplier_invoice_archive/migration.sql)
- [20261221_inventory_cost_snapshot](../prisma/migrations/20261221_inventory_cost_snapshot/migration.sql)
- [20261222_company_document_marks](../prisma/migrations/20261222_company_document_marks/migration.sql)
- [20261223_company_additional_phones](../prisma/migrations/20261223_company_additional_phones/migration.sql)
- [20261224000100_cash_tickets_and_sales_pdf_archive](../prisma/migrations/20261224000100_cash_tickets_and_sales_pdf_archive/migration.sql)
- [20261224_automatic_product_sku](../prisma/migrations/20261224_automatic_product_sku/migration.sql)
- [20261225_seed_senegal_standard_vat](../prisma/migrations/20261225_seed_senegal_standard_vat/migration.sql)
- [20261226_company_default_vat](../prisma/migrations/20261226_company_default_vat/migration.sql)
- [20261227_product_sku_function_permissions](../prisma/migrations/20261227_product_sku_function_permissions/migration.sql)
- [20261228_invoice_order_active_uniqueness](../prisma/migrations/20261228_invoice_order_active_uniqueness/migration.sql)
- [20261229_persistent_stock_alerts](../prisma/migrations/20261229_persistent_stock_alerts/migration.sql)
- [20261230_remove_legacy_stock_alert_trigger](../prisma/migrations/20261230_remove_legacy_stock_alert_trigger/migration.sql)
- [20261231_whole_quantities](../prisma/migrations/20261231_whole_quantities/migration.sql)
- [20270101_solar_vat_and_supplier_invoice_tax](../prisma/migrations/20270101_solar_vat_and_supplier_invoice_tax/migration.sql)
- [20270102_commercial_role_and_audit_position](../prisma/migrations/20270102_commercial_role_and_audit_position/migration.sql)
- [20270103_company_share_capital](../prisma/migrations/20270103_company_share_capital/migration.sql)
- [20270104_move_share_capital_to_header](../prisma/migrations/20270104_move_share_capital_to_header/migration.sql)
- [20270105_syscohada](../prisma/migrations/20270105_syscohada/migration.sql)
- [20270107_installation_service](../prisma/migrations/20270107_installation_service/migration.sql)
- [20270108_product_families](../prisma/migrations/20270108_product_families/migration.sql)
- [20270109_product_technical_attributes](../prisma/migrations/20270109_product_technical_attributes/migration.sql)
- [20270110_unique_tax_id](../prisma/migrations/20270110_unique_tax_id/migration.sql)
- [20270111_fix_unique_tax_id_whitespace](../prisma/migrations/20270111_fix_unique_tax_id_whitespace/migration.sql)
- [20270112_customer_returns](../prisma/migrations/20270112_customer_returns/migration.sql)
- [20270113_commercial_portfolio](../prisma/migrations/20270113_commercial_portfolio/migration.sql)
