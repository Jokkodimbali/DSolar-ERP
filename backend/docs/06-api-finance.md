# API — Finance, comptabilité et services transversaux

Toutes les routes incluent `/api/v1`. Les permissions affichées sont celles déclarées sur les controllers ; les repositories ajoutent des restrictions de magasin, d’état ou de rôle. `@CurrentUserId()` est injecté par le serveur. Voir [intégration frontend](05-integration-frontend.md).

## accounting

[Controller source](../src/modules/accounting/presentation/accounting.controller.ts).

Le référentiel comptable est géré par le système. Le worker crée ou répare les comptes, journaux et imputations de façon idempotente ; la lecture de l’espace comptable ne déclenche aucune écriture de configuration. Les paiements sont ventilés selon leur moyen, les dépenses selon leur catégorie, et les catégories inconnues utilisent le compte de charges diverses. Les transferts entre caisses sont journalisés sans règle propre à chaque caisse.

Les périodes civiles sont générées dans le fuseau `Africa/Dakar` pour l’année courante et les années contenant des pièces en attente. Quand des périodes existantes ne couvrent qu’une partie de l’année, le système crée uniquement les intervalles manquants. Les périodes ouvertes sont automatiquement rattachées au worker. Une période passée n’est clôturée qu’après traitement de ses pièces, validation de ses écritures, fermeture des périodes précédentes et vérification d’états complets et équilibrés. La réponse de l’espace et les exports indiquent également les mouvements de stock sans valorisation CMP et les écarts de sessions de caisse ; l’API et un verrou SQL refusent la clôture tant que ces anomalies ne sont pas prises en charge.

Le worker traite un lot toutes les 15 secondes au repos, reprend après 1 seconde tant qu’un lot complet reste à traiter et réessaie les erreurs techniques après 30 secondes ; `LEDGER_AUTOMATION_WORKER=false` le désactive explicitement. Les écritures sont idempotentes, contrôlées au centime près et protégées par des transactions sérialisables avec reprise des conflits de concurrence. Les anomalies métier restent visibles dans le suivi comptable et sont réessayées automatiquement. Les utilisateurs ne peuvent plus créer ou modifier les comptes, journaux, règles ou périodes, désactiver le worker, lancer des lots manuels ou clôturer une période depuis l’API. La contrepassation reste une action d’audit distincte pour corriger une écriture déjà validée.

Les exports produisent un dossier PDF et un classeur `.xlsx` avec synthèse, balance, grand livre, logo et coordonnées de l’entreprise.

| Méthode | Route                                          | Accès déclaré | Handler              |
| ------- | ---------------------------------------------- | ------------- | -------------------- |
| POST    | `/api/v1/accounting/stock/opening-valuation`   | users.manage  | `importOpeningStock` |
| GET     | `/api/v1/accounting/workspace`                 | users.manage  | `workspace`          |
| GET     | `/api/v1/accounting/periods/:id/statements`    | users.manage  | `statements`         |
| GET     | `/api/v1/accounting/periods/:id/automation`    | users.manage  | `automation`         |
| GET     | `/api/v1/accounting/periods/:id/pending`       | users.manage  | `pending`            |
| POST    | `/api/v1/accounting/entries/:id/reverse`       | users.manage  | `reverse`            |
| GET     | `/api/v1/accounting/periods/:id/entries`       | users.manage  | `entries`            |
| GET     | `/api/v1/accounting/periods/:id/trial-balance` | users.manage  | `balance`            |
| GET     | `/api/v1/accounting/periods/:id/export/pdf`    | users.manage  | `exportPdf`          |
| GET     | `/api/v1/accounting/periods/:id/export/xlsx`   | users.manage  | `exportXlsx`         |

```typescript
importOpeningStock(@Body() dto: StockOpeningDto, @CurrentUserId() actor: string)
workspace(@CurrentUserId() actor: string, @Query('periodId', new ParseUUIDPipe({ optional: true })) periodId?: string)
statements(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
automation(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
pending(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
reverse(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AccountingReverseDto, @CurrentUserId() actor: string)
entries(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string, @Query('accountId', new ParseUUIDPipe({ optional: true })) accountId?: string, @Query('cursor', new ParseUUIDPipe({ optional: true })) cursor?: string)
balance(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
exportPdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
exportXlsx(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
```

DTO définis dans ce controller :

```typescript
class StockOpeningLineDto {
  @IsString()
  @MaxLength(30)
  storeCode!: string;

  @IsString()
  @MaxLength(80)
  productSku!: string;

  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  quantity!: string;

  @IsString()
  @Matches(/^\d{1,16}(\.\d{1,2})?$/)
  value!: string;
}

class StockOpeningDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  effectiveAt!: string;

  @IsString()
  @MaxLength(100)
  reference!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => StockOpeningLineDto)
  lines!: StockOpeningLineDto[];
}

class AccountingReverseDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  periodId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
  @IsString()
  @MaxLength(10)
  @SwaggerField({ type: String, maxLength: 10 })
  date!: string;
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}
```

## monthly-vat

[Controller source](../src/modules/accounting/presentation/monthly-vat.controller.ts).

| Méthode | Route                                        | Accès déclaré | Handler      |
| ------- | -------------------------------------------- | ------------- | ------------ |
| GET     | `/api/v1/accounting/vat/monthly`             | users.manage  | `statement`  |
| GET     | `/api/v1/accounting/vat/monthly/export/pdf`  | users.manage  | `exportPdf`  |
| GET     | `/api/v1/accounting/vat/monthly/export/xlsx` | users.manage  | `exportXlsx` |
| POST    | `/api/v1/accounting/vat/payments`            | users.manage  | `pay`        |

```typescript
statement(@Query('month') month: string)
exportPdf(@Query('month') month: string)
exportXlsx(@Query('month') month: string)
pay(@Body() body: VatPaymentDto, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
export class VatPaymentDto {
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String })
  amount!: string;

  @IsIn(methods)
  @SwaggerField({ enum: methods })
  method!: (typeof methods)[number];

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reference!: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}
```

## treasury

[Controller source](../src/modules/treasury/presentation/treasury.controller.ts).

| Méthode | Route                                                     | Accès déclaré                 | Handler          |
| ------- | --------------------------------------------------------- | ----------------------------- | ---------------- |
| GET     | `/api/v1/treasury/registers`                              | sales.read (administrateur)   | `list`           |
| GET     | `/api/v1/treasury/registers/:id/sessions`                 | sales.read (administrateur)   | `sessions`       |
| GET     | `/api/v1/treasury/sessions/:id/movements`                 | sales.read (administrateur)   | `movements`      |
| GET     | `/api/v1/treasury/sessions/:id/reconciliation-candidates` | sales.read (administrateur)   | `candidates`     |
| POST    | `/api/v1/treasury/registers`                              | sales.manage (administrateur) | `create`         |
| PATCH   | `/api/v1/treasury/registers/:id`                          | sales.manage (administrateur) | `renameRegister` |
| POST    | `/api/v1/treasury/registers/:id/open`                     | sales.manage (administrateur) | `open`           |
| POST    | `/api/v1/treasury/sessions/:id/movements`                 | sales.manage (administrateur) | `move`           |
| GET     | `/api/v1/treasury/sessions/:id/summary`                   | sales.read (administrateur)   | `summary`        |
| POST    | `/api/v1/treasury/sessions/:id/transfer`                  | sales.manage (administrateur) | `transfer`       |
| POST    | `/api/v1/treasury/movements/:id/reverse`                  | sales.manage (administrateur) | `reverse`        |
| POST    | `/api/v1/treasury/sessions/:id/reconcile`                 | sales.manage (administrateur) | `reconcile`      |
| POST    | `/api/v1/treasury/sessions/:id/close`                     | sales.manage (administrateur) | `close`          |

```typescript
list(@CurrentUserId() actor: string)
sessions(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string, @Query() query: PageQueryDto)
movements(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string, @Query() query: PageQueryDto)
candidates(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string, @Query() query: PageQueryDto)
create(@Body() dto: TreasuryRegisterDto, @CurrentUserId() actor: string)
renameRegister(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryRegisterNameDto, @CurrentUserId() actor: string)
open(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryAmountDto, @CurrentUserId() actor: string)
move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryMovementDto, @CurrentUserId() actor: string)
summary(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
transfer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryTransferDto, @CurrentUserId() actor: string)
reverse(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryReverseDto, @CurrentUserId() actor: string)
reconcile(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryReconcileDto, @CurrentUserId() actor: string)
close(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TreasuryAmountDto, @CurrentUserId() actor: string)
```

DTO définis dans ce controller :

```typescript
class TreasuryRegisterDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}

class TreasuryRegisterNameDto {
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}

class TreasuryAmountDto {
  @IsString()
  @MaxLength(20)
  @SwaggerField({ type: String, maxLength: 20 })
  amount!: string;
}

class TreasuryMovementDto extends TreasuryAmountDto {
  @IsString()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reason!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryOperationDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryTransferDto extends TreasuryAmountDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  destinationId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryReverseDto extends TreasuryOperationDto {
  @IsString()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reason!: string;
}

class TreasuryReconcileDto extends TreasuryOperationDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  paymentId!: string;
}
```

## expenses

[Controller source](../src/modules/expenses/presentation/expenses.controller.ts).

| Méthode | Route                             | Accès déclaré                 | Handler          |
| ------- | --------------------------------- | ----------------------------- | ---------------- |
| GET     | `/api/v1/expenses/categories`     | sales.read (administrateur)   | `categories`     |
| POST    | `/api/v1/expenses/categories`     | sales.manage (administrateur) | `createCategory` |
| PATCH   | `/api/v1/expenses/categories/:id` | sales.manage (administrateur) | `renameCategory` |
| GET     | `/api/v1/expenses/search`         | sales.read (administrateur)   | `search`         |
| GET     | `/api/v1/expenses/summary`        | sales.read (administrateur)   | `summary`        |
| GET     | `/api/v1/expenses`                | sales.read (administrateur)   | `list`           |
| POST    | `/api/v1/expenses`                | sales.manage (administrateur) | `create`         |
| POST    | `/api/v1/expenses/:id/approve`    | sales.manage (administrateur) | `approve`        |
| POST    | `/api/v1/expenses/:id/pay`        | sales.manage (administrateur) | `pay`            |
| POST    | `/api/v1/expenses/:id/cancel`     | sales.manage (administrateur) | `cancel`         |
| POST    | `/api/v1/expenses/:id/refund`     | sales.manage (administrateur) | `refund`         |

```typescript
categories(@CurrentUserId() actor: string)
createCategory(@Body() dto: ExpensesCategoryDto, @CurrentUserId() actor: string)
renameCategory(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ExpensesCategoryDto, @CurrentUserId() actor: string)
search(@CurrentUserId() actor: string, @Query() query: ExpensesSearchDto)
summary(@CurrentUserId() actor: string, @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string)
list(@CurrentUserId() actor: string, @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string)
create(@Body() dto: ExpensesExpenseDto, @CurrentUserId() actor: string)
approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpensesPayDto, @CurrentUserId() actor: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpensesReasonDto, @CurrentUserId() actor: string)
refund(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpensesReasonDto, @CurrentUserId() actor: string)
```

DTO définis dans ce controller :

```typescript
class ExpensesSearchDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  storeId?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'APPROVED', 'PAID', 'CANCELLED', 'REFUNDED'])
  @SwaggerField({ required: false, enum: ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED', 'REFUNDED'] })
  status?: ExpenseCriteria['status'];
}

class ExpensesCategoryDto {
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}

class ExpensesExpenseDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  categoryId!: string;
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  description!: string;
  @IsString()
  @MaxLength(19)
  @SwaggerField({ type: String, maxLength: 19 })
  amount!: string;
  @IsOptional()
  @IsString()
  @MaxLength(19)
  @SwaggerField({ required: false, type: String, maxLength: 19 })
  taxAmount?: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class ExpensesPayDto {
  @IsIn(['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'])
  @SwaggerField({ enum: ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'] })
  method!: ExpenseMethod;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  sessionId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SwaggerField({ required: false, type: String, maxLength: 200 })
  reference?: string;
}

class ExpensesReasonDto {
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}
```

## dashboard

[Controller source](../src/modules/dashboard/presentation/dashboard.controller.ts).

| Méthode | Route                                           | Accès déclaré | Handler                   |
| ------- | ----------------------------------------------- | ------------- | ------------------------- |
| GET     | `/api/v1/dashboard/exports/receivables.csv`     | sales.read    | `exportReceivablesCsv`    |
| GET     | `/api/v1/dashboard/exports/store-sales.csv`     | sales.read    | `exportStoreSalesCsv`     |
| GET     | `/api/v1/dashboard/exports/stock-valuation.csv` | sales.read    | `exportStockValuationCsv` |
| GET     | `/api/v1/dashboard/stock-valuation`             | sales.read    | `stockValuation`          |
| GET     | `/api/v1/dashboard/procurement`                 | sales.read    | `procurement`             |
| GET     | `/api/v1/dashboard/store-sales`                 | sales.read    | `storeSales`              |
| GET     | `/api/v1/dashboard/recent-activity`             | sales.read    | `recentActivity`          |
| GET     | `/api/v1/dashboard/receivables`                 | sales.read    | `receivables`             |
| GET     | `/api/v1/dashboard/period`                      | sales.read    | `period`                  |
| GET     | `/api/v1/dashboard/monthly-revenue`             | sales.read    | `monthlyRevenue`          |
| GET     | `/api/v1/dashboard/top-products`                | sales.read    | `topProducts`             |
| GET     | `/api/v1/dashboard/overview`                    | sales.read    | `overview`                |

```typescript
exportReceivablesCsv(@CurrentUserId() actorId: string)
exportStoreSalesCsv(@CurrentUserId() actorId: string)
exportStockValuationCsv(@CurrentUserId() actorId: string)
stockValuation(@CurrentUserId() actorId: string)
procurement(@CurrentUserId() actorId: string)
storeSales(@CurrentUserId() actorId: string)
recentActivity(@CurrentUserId() actorId: string, @Query('limit') limit?: string)
receivables(@CurrentUserId() actorId: string)
period(@CurrentUserId() actorId: string, @Query('month') month: string)
monthlyRevenue(@CurrentUserId() actorId: string, @Query('year') year: string)
topProducts(@CurrentUserId() actorId: string, @Query('limit') limit?: string)
overview(@CurrentUserId() actorId: string)
```

## audit

[Controller source](../src/modules/audit/presentation/audit.controller.ts).

| Méthode | Route                   | Accès déclaré | Handler   |
| ------- | ----------------------- | ------------- | --------- |
| GET     | `/api/v1/audit/summary` | users.manage  | `summary` |
| GET     | `/api/v1/audit`         | users.manage  | `list`    |

```typescript
summary(@CurrentUserId() actorId: string, @Query('actorId', new ParseUUIDPipe({ optional: true })) filterActorId?: string, @Query('entityType') entityType?: string, @Query('entityId') entityId?: string, @Query('action') action?: string, @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string, @Query('from') from?: string, @Query('to') to?: string)
list(@CurrentUserId() actorId: string, @Query('limit') limit?: string, @Query('actorId', new ParseUUIDPipe({ optional: true })) filterActorId?: string, @Query('cursor', new ParseUUIDPipe({ optional: true })) cursor?: string, @Query('entityType') entityType?: string, @Query('entityId') entityId?: string, @Query('action') action?: string, @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string, @Query('from') from?: string, @Query('to') to?: string)
```

## notifications

[Controller source](../src/modules/notifications/presentation/notifications.controller.ts).

| Méthode | Route                            | Accès déclaré | Handler   |
| ------- | -------------------------------- | ------------- | --------- |
| GET     | `/api/v1/notifications`          | Authentifié   | `list`    |
| GET     | `/api/v1/notifications/stream`   | Authentifié   | `stream`  |
| POST    | `/api/v1/notifications/read-all` | Authentifié   | `readAll` |
| POST    | `/api/v1/notifications/:id/read` | Authentifié   | `read`    |

```typescript
list(@CurrentUserId() actorId: string, @Query() query: NotificationsNotificationQueryDto)
stream(@CurrentUserId() actorId: string, @Headers('authorization') header: string)
readAll(@CurrentUserId() actorId: string)
read(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string)
```

DTO définis dans ce controller :

```typescript
class NotificationsNotificationQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  @SwaggerField({ required: false, enum: ['true', 'false'] })
  read?: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @SwaggerField({ required: false, type: String, maxLength: 80 })
  action?: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) storeId?: string;
}
```

## company-settings

[Controller source](../src/modules/settings/presentation/company-settings.controller.ts).

| Méthode | Route                                  | Accès déclaré | Handler                  |
| ------- | -------------------------------------- | ------------- | ------------------------ |
| GET     | `/api/v1/settings/company/application` | Authentifié   | `applicationPreferences` |
| GET     | `/api/v1/settings/company`             | users.manage  | `get`                    |
| PUT     | `/api/v1/settings/company`             | users.manage  | `save`                   |

```typescript
applicationPreferences()
get(@CurrentUserId() actorId: string)
save(@CurrentUserId() actorId: string, @Body() body: CompanySettingsCompanySettingsDto)
```

DTO définis dans ce controller :

```typescript
class CompanySettingsCompanySettingsDto implements CompanySettingsInput {
  @IsInt()
  @Min(0)
  @Max(2147483646)
  @SwaggerField({ type: 'integer', minimum: 0, maximum: 2147483646 })
  expectedRevision!: number;
  @IsString() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) legalName!: string;
  @IsString() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) tradeName!: string;
  @IsString() @MaxLength(80) @SwaggerField({ type: String, maxLength: 80 }) taxId!: string;
  @IsString() @MaxLength(100) @SwaggerField({ type: String, maxLength: 100 }) registrationNumber!: string;
  @IsString() @MaxLength(100) @SwaggerField({ type: String, maxLength: 100 }) legalForm!: string;
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @SwaggerField({ required: false, type: String, maxLength: 20 })
  shareCapital?: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) address!: string;
  @IsString() @MaxLength(60) @SwaggerField({ type: String, maxLength: 60 }) phone!: string;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  @SwaggerField({ required: false, type: [String] })
  additionalPhones?: string[];
  @IsString() @MaxLength(254) @SwaggerField({ type: String, maxLength: 254 }) email!: string;
  @IsString() @MaxLength(300) @SwaggerField({ type: String, maxLength: 300 }) website!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) logoUrl!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) stampUrl!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) signatureUrl!: string;
  @IsString() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) bankName!: string;
  @IsString() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) bankAccount!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) documentFooter!: string;
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @SwaggerField({ required: false, type: String, maxLength: 80 })
  timeZone?: string;
  @IsString()
  @Matches(/^(?:100(?:\.0{1,4})?|(?:0|[1-9]\d?)(?:\.\d{1,4})?)$/)
  @SwaggerField({ type: String, pattern: '0 à 100 avec 4 décimales maximum' })
  defaultTaxRate!: string;
  @IsBoolean() @SwaggerField({ type: Boolean }) notificationsEnabled!: boolean;
  @IsInt()
  @Min(0)
  @Max(1000000)
  @SwaggerField({ type: 'integer', minimum: 0, maximum: 1000000 })
  lowStockThreshold!: number;
}
```

## image

[Controller source](../src/modules/media/presentation/image.controller.ts).

| Méthode | Route                              | Accès déclaré   | Handler     |
| ------- | ---------------------------------- | --------------- | ----------- |
| POST    | `/api/v1/media/company/logo`       | users.manage    | `logo`      |
| POST    | `/api/v1/media/company/stamp`      | users.manage    | `stamp`     |
| POST    | `/api/v1/media/company/signature`  | users.manage    | `signature` |
| POST    | `/api/v1/media/products/:id/photo` | products.manage | `photo`     |
| GET     | `/api/v1/media/products/:id/photo` | products.read   | `latest`    |
| GET     | `/api/v1/media/images/:id`         | Authentifié     | `get`       |

```typescript
logo(@CurrentUserId() actorId: string, @UploadedFile() file?: UploadedImage)
stamp(@CurrentUserId() actorId: string, @UploadedFile() file?: UploadedImage)
signature(@CurrentUserId() actorId: string, @UploadedFile() file?: UploadedImage)
photo(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: UploadedImage)
latest(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string)
get(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string)
```

## DTO externes

Sources de validation complémentaires :

- [infrastructure/http/page-query.dto.ts](../src/infrastructure/http/page-query.dto.ts)
