# API — Achats, ventes, retours, facturation et règlements

Toutes les routes incluent `/api/v1`. Les permissions déclarées ne remplacent pas les contrôles de magasin, d'état ou de rôle du repository. `@CurrentUserId()` est injecté par le serveur. Les montants et quantités sont validés selon le DTO ; conserver les chaînes décimales lorsqu'elles sont exigées. Voir [flux métier](03-flux-metier.md).

## goods-receipts

[Controller source](../src/modules/procurement/presentation/goods-receipts.controller.ts).

| Méthode | Route                                | Accès déclaré    | Handler   |
| ------- | ------------------------------------ | ---------------- | --------- |
| GET     | `/api/v1/goods-receipts`             | inventory.manage | `list`    |
| GET     | `/api/v1/goods-receipts/:id`         | inventory.manage | `get`     |
| POST    | `/api/v1/goods-receipts`             | inventory.manage | `create`  |
| POST    | `/api/v1/goods-receipts/:id/cancel`  | inventory.manage | `cancel`  |
| POST    | `/api/v1/goods-receipts/:id/confirm` | inventory.manage | `confirm` |

```typescript
list(@CurrentUserId() actorId: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
create(@Body() dto: GoodsReceiptsCreateGoodsReceiptDto, @CurrentUserId() actorId: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
class GoodsReceiptsReceiptLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) productId!: string;
  @IsInt({ message: WHOLE_QUANTITY_MESSAGE })
  @Min(1)
  @Max(MAX_WHOLE_QUANTITY)
  @SwaggerField({ type: Number, minimum: 1, maximum: MAX_WHOLE_QUANTITY })
  quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) unitCost!: number;
}

class GoodsReceiptsCreateGoodsReceiptDto {
  @IsString() @IsNotEmpty() @MaxLength(100) @SwaggerField({ type: String, maxLength: 100 }) number!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) purchaseOrderId!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) storeId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => GoodsReceiptsReceiptLineDto)
  @SwaggerField({ type: () => [GoodsReceiptsReceiptLineDto], minItems: 1, maxItems: 100 })
  lines!: GoodsReceiptsReceiptLineDto[];
}
```

## procurement-search

[Controller source](../src/modules/procurement/presentation/procurement-search.controller.ts).

| Méthode | Route                            | Accès déclaré    | Handler     |
| ------- | -------------------------------- | ---------------- | ----------- |
| GET     | `/api/v1/suppliers/search`       | inventory.manage | `suppliers` |
| GET     | `/api/v1/purchase-orders/search` | inventory.manage | `orders`    |
| GET     | `/api/v1/goods-receipts/search`  | inventory.manage | `receipts`  |

```typescript
suppliers(@CurrentUserId() actor: string, @Query() query: ProcurementSearchProcurementQueryDto)
orders(@CurrentUserId() actor: string, @Query() query: ProcurementSearchProcurementQueryDto)
receipts(@CurrentUserId() actor: string, @Query() query: ProcurementSearchProcurementQueryDto)
```

DTO définis dans ce controller :

```typescript
class ProcurementSearchProcurementQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  @SwaggerField({ required: false, enum: ['true', 'false'] })
  active?: string;
  @IsOptional()
  @IsIn(['true', 'false'])
  @SwaggerField({ required: false, enum: ['true', 'false'] })
  outstanding?: string;
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @SwaggerField({ required: false, type: String, maxLength: 40 })
  status?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  supplierId?: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) storeId?: string;
}
```

## purchase-orders

[Controller source](../src/modules/procurement/presentation/purchase-orders.controller.ts).

| Méthode | Route                                  | Accès déclaré    | Handler       |
| ------- | -------------------------------------- | ---------------- | ------------- |
| GET     | `/api/v1/purchase-orders`              | inventory.manage | `list`        |
| GET     | `/api/v1/purchase-orders/outstanding`  | inventory.manage | `outstanding` |
| GET     | `/api/v1/purchase-orders/:id`          | inventory.manage | `get`         |
| GET     | `/api/v1/purchase-orders/:id/progress` | inventory.manage | `progress`    |
| POST    | `/api/v1/purchase-orders`              | inventory.manage | `create`      |
| POST    | `/api/v1/purchase-orders/:id/cancel`   | inventory.manage | `cancel`      |
| POST    | `/api/v1/purchase-orders/:id/confirm`  | inventory.manage | `confirm`     |

```typescript
list()
outstanding()
get(@Param('id', ParseUUIDPipe) id: string)
progress(@Param('id', ParseUUIDPipe) id: string)
create(@Body() dto: PurchaseOrdersCreatePurchaseOrderDto, @CurrentUserId() actorId: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
class PurchaseOrdersPurchaseOrderLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) productId!: string;
  @IsInt({ message: WHOLE_QUANTITY_MESSAGE })
  @Min(1)
  @Max(MAX_WHOLE_QUANTITY)
  @SwaggerField({ type: Number, minimum: 1, maximum: MAX_WHOLE_QUANTITY })
  quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) unitCost!: number;
}

class PurchaseOrdersCreatePurchaseOrderDto {
  @IsString() @IsNotEmpty() @MaxLength(100) @SwaggerField({ type: String, maxLength: 100 }) number!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) supplierId!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrdersPurchaseOrderLineDto)
  @SwaggerField({ type: () => [PurchaseOrdersPurchaseOrderLineDto], minItems: 1, maxItems: 100 })
  lines!: PurchaseOrdersPurchaseOrderLineDto[];
}
```

## supplier-purchases

[Controller source](../src/modules/procurement/presentation/supplier-purchases.controller.ts).

| Méthode | Route                                     | Accès déclaré | Handler   |
| ------- | ----------------------------------------- | ------------- | --------- |
| GET     | `/api/v1/suppliers/:id/purchases-summary` | users.manage  | `summary` |

```typescript
summary(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

## suppliers

[Controller source](../src/modules/procurement/presentation/suppliers.controller.ts).

| Méthode | Route                              | Accès déclaré    | Handler      |
| ------- | ---------------------------------- | ---------------- | ------------ |
| GET     | `/api/v1/suppliers`                | inventory.manage | `list`       |
| GET     | `/api/v1/suppliers/:id`            | inventory.manage | `get`        |
| POST    | `/api/v1/suppliers`                | inventory.manage | `create`     |
| PATCH   | `/api/v1/suppliers/:id`            | inventory.manage | `update`     |
| POST    | `/api/v1/suppliers/:id/activate`   | inventory.manage | `activate`   |
| POST    | `/api/v1/suppliers/:id/deactivate` | inventory.manage | `deactivate` |

```typescript
list()
get(@Param('id', ParseUUIDPipe) id: string)
create(@Body() dto: SupplierDto, @CurrentUserId() actorId: string)
update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto, @CurrentUserId() actorId: string)
activate(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
export class SupplierDto {
  @IsOptional()
  @IsUUID('4')
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  operationKey?: string;
  @IsString() @IsNotEmpty() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) name!: string;
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  taxId!: string;
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 50 })
  phone?: string | null;
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @SwaggerField({ required: false, nullable: true, type: String, format: 'email', maxLength: 254 })
  email?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 500 })
  address?: string | null;
}

export class UpdateSupplierDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  @SwaggerField({ required: false, type: String, maxLength: 180 })
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 100 })
  taxId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 50 })
  phone?: string | null;
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @SwaggerField({ required: false, nullable: true, type: String, format: 'email', maxLength: 254 })
  email?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 500 })
  address?: string | null;
}
```

## supplier-invoices

[Controller source](../src/modules/procurement/presentation/supplier-invoices.controller.ts).

| Méthode | Route                                                | Accès déclaré | Handler    |
| ------- | ---------------------------------------------------- | ------------- | ---------- |
| GET     | `/api/v1/suppliers/:id/invoices`                     | users.manage  | `list`     |
| POST    | `/api/v1/suppliers/:id/invoices`                     | users.manage  | `upload`   |
| GET     | `/api/v1/suppliers/:id/invoices/:invoiceId/preview`  | users.manage  | `preview`  |
| GET     | `/api/v1/suppliers/:id/invoices/:invoiceId/download` | users.manage  | `download` |

```typescript
list(@Param('id', ParseUUIDPipe) supplierId: string, @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number, @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number)
upload(@Param('id', ParseUUIDPipe) supplierId: string, @CurrentUserId() actorId: string, @Body() body: SupplierInvoiceUploadDto, @UploadedFile() file?: UploadedSupplierInvoice)
preview(@Param('id', ParseUUIDPipe) supplierId: string, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string)
download(@Param('id', ParseUUIDPipe) supplierId: string, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
export class SupplierInvoiceUploadDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  reference!: string;

  @IsDateString()
  @SwaggerField({ type: String, format: 'date' })
  issuedAt!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ required: false, type: String, pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' })
  amount?: string;

  @IsString() @Matches(/^\d{1,16}(?:\.\d{1,2})?$/) amountHt!: string;
  @IsString() @Matches(/^\d{1,16}(?:\.\d{1,2})?$/) taxAmount!: string;
  @IsString() @IsIn(['true', 'false']) taxDeductible!: string;
}
```

## supplier-payments

[Controller source](../src/modules/procurement/presentation/supplier-payments.controller.ts).

| Méthode | Route                                                                    | Accès déclaré | Handler   |
| ------- | ------------------------------------------------------------------------ | ------------- | --------- |
| POST    | `/api/v1/suppliers/:id/invoices/:invoiceId/payments`                     | users.manage  | `pay`     |
| POST    | `/api/v1/suppliers/:id/invoices/:invoiceId/payments/:paymentId/reversal` | users.manage  | `reverse` |

```typescript
pay(@Param('id', ParseUUIDPipe) supplierId: string, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @Body() body: SupplierPaymentDto, @CurrentUserId() actorId: string)
reverse(@Param('id', ParseUUIDPipe) supplierId: string, @Param('invoiceId', ParseUUIDPipe) invoiceId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Body() body: SupplierPaymentReversalDto, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
export class SupplierPaymentDto {
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String })
  amount!: string;

  @IsIn(methods)
  @SwaggerField({ enum: methods })
  method!: (typeof methods)[number];

  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  sessionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SwaggerField({ required: false, type: String, maxLength: 200 })
  reference?: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

export class SupplierPaymentReversalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}
```

## supplier-returns

[Controller source](../src/modules/supplier-returns/presentation/supplier-returns.controller.ts).

| Méthode | Route                                                | Accès déclaré    | Handler            |
| ------- | ---------------------------------------------------- | ---------------- | ------------------ |
| GET     | `/api/v1/supplier-returns`                           | inventory.manage | `list`             |
| GET     | `/api/v1/supplier-returns/search`                    | inventory.manage | `search`           |
| GET     | `/api/v1/supplier-returns/receipts/:id/options`      | inventory.manage | `receiptOptions`   |
| GET     | `/api/v1/supplier-returns/:id`                       | inventory.manage | `get`              |
| POST    | `/api/v1/supplier-returns`                           | inventory.manage | `create`           |
| GET     | `/api/v1/supplier-returns/receipt-lines/:id/serials` | inventory.manage | `availableSerials` |
| POST    | `/api/v1/supplier-returns/receipt-lines/:id/serials` | inventory.manage | `registerSerials`  |
| POST    | `/api/v1/supplier-returns/:id/confirm`               | inventory.manage | `confirm`          |
| POST    | `/api/v1/supplier-returns/:id/cancel`                | inventory.manage | `cancel`           |
| POST    | `/api/v1/supplier-returns/:id/credit`                | sales.manage     | `credit`           |

```typescript
list(@CurrentUserId() actor: string, @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string)
search(@CurrentUserId() actor: string, @Query() query: SupplierReturnQueryDto)
receiptOptions(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
create(@Body() dto: SupplierReturnsReturnDto, @CurrentUserId() actor: string)
availableSerials(@Param('id', ParseUUIDPipe) id: string, @Query() query: PageQueryDto, @CurrentUserId() actor: string)
registerSerials(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierReturnsRegisterSerialsDto, @CurrentUserId() actor: string)
confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierReturnsReasonDto, @CurrentUserId() actor: string)
credit(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierReturnsCreditDto, @CurrentUserId() actor: string)
```

DTO définis dans ce controller :

```typescript
class SupplierReturnQueryDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  storeId?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'CONFIRMED', 'CANCELLED'])
  @SwaggerField({ required: false, enum: ['DRAFT', 'CONFIRMED', 'CANCELLED'] })
  status?: SupplierReturnCriteria['status'];
}

class SupplierReturnsReturnLineDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  receiptLineId!: string;
  @IsString()
  @Matches(POSITIVE_WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: POSITIVE_WHOLE_QUANTITY_PATTERN.source })
  quantity!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  @SwaggerField({ required: false, type: [String], maxItems: 100, uniqueItems: true })
  serialIds?: string[];
}

class SupplierReturnsReturnDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  receiptId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SupplierReturnsReturnLineDto)
  @SwaggerField({ type: () => [SupplierReturnsReturnLineDto], minItems: 1, maxItems: 100 })
  lines!: SupplierReturnsReturnLineDto[];
}

class SupplierReturnsRegisterSerialsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(150, { each: true })
  @SwaggerField({ type: [String], minItems: 1, maxItems: 100, uniqueItems: true })
  serials!: string[];
}

class SupplierReturnsReasonDto {
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}

class SupplierReturnsCreditDto {
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  reference!: string;
  @IsOptional()
  @IsString()
  @MaxLength(19)
  @SwaggerField({ required: false, type: String, maxLength: 19 })
  taxAmount?: string;
}
```

## customers

[Controller source](../src/modules/sales/presentation/customers.controller.ts).

| Méthode | Route                   | Accès déclaré | Handler  |
| ------- | ----------------------- | ------------- | -------- |
| GET     | `/api/v1/customers`     | sales.read    | `list`   |
| GET     | `/api/v1/customers/:id` | sales.read    | `get`    |
| POST    | `/api/v1/customers`     | sales.manage  | `create` |
| PATCH   | `/api/v1/customers/:id` | sales.manage  | `update` |

```typescript
list(@CurrentUserId() actorId: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
create(@Body() dto: CreateCustomerDto, @CurrentUserId() actorId: string)
update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCustomerDto, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
export class CreateCustomerDto {
  @IsOptional()
  @IsUUID('4')
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  operationKey?: string;
  @IsString() @IsNotEmpty() @MaxLength(180) @SwaggerField({ type: String, maxLength: 180 }) name!: string;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 100 })
  taxId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 50 })
  phone?: string | null;
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @SwaggerField({ required: false, nullable: true, type: String, format: 'email', maxLength: 254 })
  email?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 500 })
  address?: string | null;
}

export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  @SwaggerField({ required: false, type: String, maxLength: 180 })
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 100 })
  taxId?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 50 })
  phone?: string | null;
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @SwaggerField({ required: false, nullable: true, type: String, format: 'email', maxLength: 254 })
  email?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ required: false, nullable: true, type: String, maxLength: 500 })
  address?: string | null;
}
```

## commercial-search

[Controller source](../src/modules/sales/presentation/commercial-search.controller.ts).

| Méthode | Route                         | Accès déclaré | Handler       |
| ------- | ----------------------------- | ------------- | ------------- |
| GET     | `/api/v1/customers/search`    | sales.read    | `customers`   |
| GET     | `/api/v1/proformas/search`    | sales.read    | `proformas`   |
| GET     | `/api/v1/sales-orders/search` | sales.read    | `orders`      |
| GET     | `/api/v1/invoices/search`     | sales.read    | `invoices`    |
| GET     | `/api/v1/deliveries/search`   | sales.read    | `deliveries`  |
| GET     | `/api/v1/payments/search`     | sales.read    | `payments`    |
| GET     | `/api/v1/credit-notes/search` | sales.read    | `creditNotes` |

```typescript
customers(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
proformas(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
orders(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
invoices(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
deliveries(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
payments(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
creditNotes(@CurrentUserId() actor: string, @Query() query: CommercialSearchCommercialQueryDto)
```

DTO définis dans ce controller :

```typescript
class CommercialSearchCommercialQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @SwaggerField({ required: false, type: String, maxLength: 40 })
  status?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  customerId?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  commercialId?: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) storeId?: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) orderId?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  proformaId?: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) invoiceId?: string;
}
```

Un commercial ne reçoit que ses propres ventes, quels que soient les filtres. Pour les clients, `search` parcourt toutes les fiches de l'équipe, avec `commercial` à `null` pour celles qu'il ne suit pas ; sans `search`, il reçoit ses clients et ceux à qui il a fait un devis. La recherche ignore accents, casse, ordre des mots, espaces et indicatif 221. Pour les clients seulement, l'administrateur peut filtrer par responsable avec `commercialId`, ou demander les clients sans responsable avec `status=UNASSIGNED`.

## commercial-workspace

[Controller source](../src/modules/sales/presentation/commercial-workspace.controller.ts).

| Méthode | Route                                          | Accès déclaré                 | Handler     |
| ------- | ---------------------------------------------- | ----------------------------- | ----------- |
| GET     | `/api/v1/commercial/dashboard`                 | sales.read                    | `dashboard` |
| PUT     | `/api/v1/commercial/goals/:commercialId`       | sales.manage (administrateur) | `goal`      |
| PUT     | `/api/v1/commercial/customers/:id/responsible` | sales.manage (administrateur) | `assign`    |
| POST    | `/api/v1/commercial/reminders`                 | sales.manage                  | `reminder`  |
| PATCH   | `/api/v1/commercial/reminders/:id/complete`    | sales.manage                  | `complete`  |
| PATCH   | `/api/v1/commercial/orders/:id/due`            | sales.manage                  | `due`       |

```typescript
dashboard(@CurrentUserId() actorId: string, @Query() query: CommercialDashboardQueryDto)
goal(@CurrentUserId() actorId: string, @Param('commercialId', ParseUUIDPipe) commercialId: string, @Body() input: CommercialGoalDto)
assign(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: CommercialAssignmentDto)
reminder(@CurrentUserId() actorId: string, @Body() input: CommercialReminderDto)
complete(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string)
due(@CurrentUserId() actorId: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: CommercialDueDateDto)
```

DTO définis dans ce controller :

```typescript
class CommercialDashboardQueryDto {
  @Matches(MONTH) @SwaggerField({ type: String, example: '2027-01' }) month!: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  commercialId?: string;
}

class CommercialGoalDto {
  @Matches(MONTH) @SwaggerField({ type: String, example: '2027-01' }) month!: string;
  @Matches(AMOUNT) @SwaggerField({ type: String, example: '5000000' }) revenue!: string;
  @IsInt() @Min(0) @Max(100000) @SwaggerField({ type: Number, example: 20 }) sales!: number;
  @Matches(AMOUNT) @SwaggerField({ type: String, example: '4000000' }) collected!: string;
}

class CommercialAssignmentDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) commercialId!: string;
}

class CommercialReminderDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) customerId!: string;
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) orderId?: string;
  @Matches(CALENDAR_DAY) @SwaggerField({ type: String, example: '2027-01-15' }) dueAt!: string;
  @IsString() @MaxLength(500) @SwaggerField({ type: String, maxLength: 500 }) note!: string;
}

class CommercialDueDateDto {
  @Matches(CALENDAR_DAY) @SwaggerField({ type: String, example: '2027-01-31' }) dueAt!: string;
}
```

Sans `commercialId`, l'administrateur reçoit les totaux de l'équipe et une ligne par commercial (`team`), avec une ligne « sans commercial » s'il reste des ventes à attribuer. Un commercial reçoit toujours ses propres chiffres ; demander ceux d'un collègue répond 403. Les listes `receivables` et `reminders` sont limitées à 50 lignes ; `receivablesTotal` donne le nombre réel. Règles de calcul : [portefeuille commercial](03-flux-metier.md#portefeuille-commercial).

## proformas

[Controller source](../src/modules/sales/presentation/proformas.controller.ts).

| Méthode | Route                          | Accès déclaré | Handler  |
| ------- | ------------------------------ | ------------- | -------- |
| GET     | `/api/v1/proformas`            | sales.read    | `list`   |
| GET     | `/api/v1/proformas/:id`        | sales.read    | `get`    |
| POST    | `/api/v1/proformas`            | sales.manage  | `create` |
| POST    | `/api/v1/proformas/:id/issue`  | sales.manage  | `issue`  |
| PUT     | `/api/v1/proformas/:id`        | sales.manage  | `update` |
| POST    | `/api/v1/proformas/:id/accept` | sales.manage  | `accept` |
| POST    | `/api/v1/proformas/:id/cancel` | sales.manage  | `cancel` |
| POST    | `/api/v1/proformas/:id/expire` | sales.manage  | `expire` |

```typescript
list(@CurrentUserId() actorId: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
create(@Body() dto: ProformasCreateProformaDto, @CurrentUserId() actorId: string)
issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProformasCreateProformaDto, @CurrentUserId() actorId: string)
accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
expire(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

DTO définis dans ce controller :

```typescript
class ProformasProformaLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) productId!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) storeId!: string;
  @IsInt({ message: WHOLE_QUANTITY_MESSAGE })
  @Min(1)
  @Max(MAX_WHOLE_QUANTITY)
  @SwaggerField({ type: Number, minimum: 1, maximum: MAX_WHOLE_QUANTITY })
  quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) unitPrice!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) discount!: number;
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  @SwaggerField({ type: Number, minimum: 0, maximum: 100 })
  taxRate!: number;
}

class ProformasCreateProformaDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @SwaggerField({ required: false, type: String, maxLength: 100 })
  number?: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) customerId!: string;
  @IsOptional()
  @IsDateString()
  @SwaggerField({ required: false, type: String, format: 'date-time' })
  expiresAt?: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  @SwaggerField({ required: false, type: Number, minimum: 0 })
  installation?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProformasProformaLineDto)
  @SwaggerField({ type: () => [ProformasProformaLineDto], minItems: 1 })
  lines!: ProformasProformaLineDto[];
}
```

## site-orders

[Controller source](../src/modules/sales/presentation/site-orders.controller.ts). Routes réservées au serveur du site public : l'en-tête `x-site-key` remplace la session. Fonctionnement : [liaison avec le site](dsolar-site-sync.md#commandes-du-site).

| Méthode | Route                                                  | Accès déclaré | Handler    |
| ------- | ------------------------------------------------------ | ------------- | ---------- |
| POST    | `/api/v1/integrations/site/orders`                     | Clé du site   | `receive`  |
| GET     | `/api/v1/integrations/site/orders/:reference`          | Clé du site   | `status`   |
| GET     | `/api/v1/integrations/site/orders/:reference/document` | Clé du site   | `document` |

```typescript
receive(@Body() input: SiteOrderDto)
status(@Param('reference', ParseUUIDPipe) reference: string)
document(@Param('reference', ParseUUIDPipe) reference: string)
```

## orders

[Controller source](../src/modules/sales/presentation/orders.controller.ts).

| Méthode | Route                                        | Accès déclaré | Handler    |
| ------- | -------------------------------------------- | ------------- | ---------- |
| GET     | `/api/v1/sales-orders`                       | sales.read    | `list`     |
| GET     | `/api/v1/sales-orders/:id`                   | sales.read    | `get`      |
| POST    | `/api/v1/sales-orders/:id/cancel`            | sales.manage  | `cancel`   |
| POST    | `/api/v1/sales-orders/:id/confirm`           | sales.manage  | `confirm`  |
| POST    | `/api/v1/sales-orders/from-proforma/:id`     | sales.manage  | `convert`  |
| POST    | `/api/v1/sales-orders/validate-proforma/:id` | sales.manage  | `validate` |

```typescript
list(@CurrentUserId() actorId: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
convert(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
validate(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string, @Body() input: ValidateProformaDto)
```

`ValidateProformaDto` accepte `mode` (`FULL` ou `PARTIAL`), `method`, `amount` (première tranche), `balanceDueAt` (échéance du solde, `AAAA-MM-JJ`) et `seenLineIds`.

## deliveries

[Controller source](../src/modules/sales/presentation/deliveries.controller.ts).

| Méthode | Route                                                          | Accès déclaré | Handler    |
| ------- | -------------------------------------------------------------- | ------------- | ---------- |
| POST    | `/api/v1/sales-orders/:orderId/deliveries`                     | sales.manage  | `create`   |
| PUT     | `/api/v1/sales-orders/:orderId/deliveries/:deliveryId`         | sales.manage  | `update`   |
| POST    | `/api/v1/sales-orders/:orderId/deliveries/:deliveryId/confirm` | sales.manage  | `confirm`  |
| POST    | `/api/v1/sales-orders/:orderId/deliveries/:deliveryId/cancel`  | sales.manage  | `cancel`   |
| GET     | `/api/v1/sales-orders/:orderId/deliveries`                     | sales.read    | `list`     |
| GET     | `/api/v1/sales-orders/:orderId/deliveries/progress`            | sales.read    | `progress` |
| GET     | `/api/v1/sales-orders/:orderId/deliveries/:deliveryId`         | sales.read    | `get`      |

```typescript
create(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string, @Body() input: CreateDeliveryDto)
update(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('deliveryId', ParseUUIDPipe) deliveryId: string, @CurrentUserId() actorId: string, @Body() input: UpdateDeliveryDto)
confirm(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('deliveryId', ParseUUIDPipe) deliveryId: string, @CurrentUserId() actorId: string)
cancel(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('deliveryId', ParseUUIDPipe) deliveryId: string, @CurrentUserId() actorId: string)
list(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
progress(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
get(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('deliveryId', ParseUUIDPipe) deliveryId: string, @CurrentUserId() actorId: string)
```

## invoices

[Controller source](../src/modules/sales/presentation/invoices.controller.ts).

| Méthode | Route                                  | Accès déclaré                 | Handler           |
| ------- | -------------------------------------- | ----------------------------- | ----------------- |
| GET     | `/api/v1/invoices`                     | sales.read                    | `list`            |
| GET     | `/api/v1/invoices/:id`                 | sales.read                    | `get`             |
| POST    | `/api/v1/invoices/from-order/:orderId` | sales.manage                  | `createFromOrder` |
| POST    | `/api/v1/invoices/:id/issue`           | sales.manage                  | `issue`           |
| POST    | `/api/v1/invoices/:id/cancel`          | sales.manage (administrateur) | `cancel`          |

```typescript
list(@CurrentUserId() actorId: string)
get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
createFromOrder(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

## credit-notes

[Controller source](../src/modules/sales/presentation/credit-notes.controller.ts).

| Méthode | Route                                                      | Accès déclaré                 | Handler          |
| ------- | ---------------------------------------------------------- | ----------------------------- | ---------------- |
| GET     | `/api/v1/invoices/:invoiceId/credit-notes`                 | sales.read                    | `list`           |
| POST    | `/api/v1/invoices/:invoiceId/credit-notes/preview`         | sales.manage (administrateur) | `preview`        |
| POST    | `/api/v1/invoices/:invoiceId/credit-notes`                 | sales.manage (administrateur) | `issue`          |
| GET     | `/api/v1/invoices/:invoiceId/credit-notes/returns/options` | sales.manage (administrateur) | `returnOptions`  |
| POST    | `/api/v1/invoices/:invoiceId/credit-notes/returns`         | sales.manage (administrateur) | `customerReturn` |

```typescript
list(@Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string)
preview(@Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string, @Body() input: PreviewCreditNoteDto)
issue(@Param('invoiceId', ParseUUIDPipe) invoiceId: string, @CurrentUserId() actorId: string, @Body() input: IssueCreditNoteDto)
```

## payments

[Controller source](../src/modules/sales/presentation/payments.controller.ts).

| Méthode | Route                                                                                | Accès déclaré                 | Handler            |
| ------- | ------------------------------------------------------------------------------------ | ----------------------------- | ------------------ |
| GET     | `/api/v1/sales-orders/:orderId/payments`                                             | sales.read                    | `list`             |
| GET     | `/api/v1/sales-orders/:orderId/payments/allocations`                                 | sales.read                    | `allocations`      |
| GET     | `/api/v1/sales-orders/:orderId/payments/summary`                                     | sales.read                    | `summary`          |
| POST    | `/api/v1/sales-orders/:orderId/payments`                                             | sales.manage                  | `record`           |
| POST    | `/api/v1/sales-orders/:orderId/payments/:paymentId/reverse`                          | sales.manage (administrateur) | `reverse`          |
| POST    | `/api/v1/sales-orders/:orderId/payments/:paymentId/allocations/:allocationId/cancel` | sales.manage (administrateur) | `cancelAllocation` |
| POST    | `/api/v1/sales-orders/:orderId/payments/:paymentId/allocations`                      | sales.manage                  | `allocate`         |

```typescript
list(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
allocations(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
summary(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string)
record(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUserId() actorId: string, @Body() input: RecordPaymentDto)
reverse(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @CurrentUserId() actorId: string, @Body() input: ReversePaymentDto)
cancelAllocation(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @Param('allocationId', ParseUUIDPipe) allocationId: string, @CurrentUserId() actorId: string, @Body() input: ReversePaymentDto)
allocate(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('paymentId', ParseUUIDPipe) paymentId: string, @CurrentUserId() actorId: string, @Body() input: AllocatePaymentDto)
```

## sales-documents

[Controller source](../src/modules/sales/presentation/sales-documents.controller.ts).

| Méthode | Route                                              | Accès déclaré | Handler      |
| ------- | -------------------------------------------------- | ------------- | ------------ |
| GET     | `/api/v1/proformas/:id/pdf`                        | sales.read    | `proforma`   |
| GET     | `/api/v1/sales-orders/:orderId/deliveries/:id/pdf` | sales.read    | `delivery`   |
| GET     | `/api/v1/sales-orders/:orderId/payments/:id/pdf`   | sales.read    | `payment`    |
| GET     | `/api/v1/credit-notes/:id/pdf`                     | sales.read    | `creditNote` |
| GET     | `/api/v1/invoices/:id/pdf`                         | sales.read    | `invoice`    |

```typescript
proforma(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
delivery(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
payment(@Param('orderId', ParseUUIDPipe) orderId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
creditNote(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
invoice(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

## sales-company-brand

[Controller source](../src/modules/sales/presentation/sales-company-brand.controller.ts).

| Méthode | Route                         | Accès déclaré                                                  | Handler |
| ------- | ----------------------------- | -------------------------------------------------------------- | ------- |
| GET     | `/api/v1/sales/company-brand` | une parmi sales.read, sales.manage, products.read, stores.read | `get`   |

```typescript
get();
```

## sales-report

[Controller source](../src/modules/sales/presentation/sales-report.controller.ts).

| Méthode | Route                           | Accès déclaré | Handler   |
| ------- | ------------------------------- | ------------- | --------- |
| GET     | `/api/v1/sales/reports/summary` | sales.read    | `summary` |

```typescript
summary(@CurrentUserId() actorId: string)
```

## sales-records

[Controller source](../src/modules/sales/presentation/sales-records.controller.ts).

| Méthode | Route                                        | Accès déclaré | Handler          |
| ------- | -------------------------------------------- | ------------- | ---------------- |
| GET     | `/api/v1/sales-records/tickets`              | sales.read    | `tickets`        |
| GET     | `/api/v1/sales-records/tickets/:id`          | sales.read    | `ticket`         |
| POST    | `/api/v1/sales-records/tickets/proforma/:id` | sales.manage  | `proformaTicket` |
| POST    | `/api/v1/sales-records/tickets/order/:id`    | sales.manage  | `orderTicket`    |
| POST    | `/api/v1/sales-records/tickets/sync`         | sales.manage  | `syncTickets`    |
| GET     | `/api/v1/sales-records/archives`             | sales.read    | `archives`       |
| POST    | `/api/v1/sales-records/archives/sync`        | sales.manage  | `syncArchives`   |
| GET     | `/api/v1/sales-records/archives/:id/pdf`     | sales.read    | `pdf`            |

```typescript
tickets(@Query('day') day: string, @CurrentUserId() actorId: string)
ticket(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
syncTickets(@CurrentUserId() actorId: string)
archives(@CurrentUserId() actorId: string)
syncArchives(@CurrentUserId() actorId: string)
pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string)
```

`day` est au format `AAAA-MM-JJ` (heure de Dakar). Mise en service et impression : [tickets de caisse et archives](../../docs/tickets-pos-8370-et-archives.md).

## DTO externes

Sources de validation complémentaires :

- [infrastructure/http/page-query.dto.ts](../src/infrastructure/http/page-query.dto.ts)
- [modules/sales/presentation/allocate-payment.dto.ts](../src/modules/sales/presentation/allocate-payment.dto.ts)
- [modules/sales/presentation/create-delivery.dto.ts](../src/modules/sales/presentation/create-delivery.dto.ts)
- [modules/sales/presentation/issue-credit-note.dto.ts](../src/modules/sales/presentation/issue-credit-note.dto.ts)
- [modules/sales/presentation/record-payment.dto.ts](../src/modules/sales/presentation/record-payment.dto.ts)
- [modules/sales/presentation/reverse-payment.dto.ts](../src/modules/sales/presentation/reverse-payment.dto.ts)
- [modules/sales/presentation/update-delivery.dto.ts](../src/modules/sales/presentation/update-delivery.dto.ts)
- [modules/sales/presentation/validate-proforma.dto.ts](../src/modules/sales/presentation/validate-proforma.dto.ts)
