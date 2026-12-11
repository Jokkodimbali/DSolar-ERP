import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { IdentityModule } from '../identity/identity.module';
import { SUPPLIERS_REPOSITORY } from './application/suppliers.repository';
import { SuppliersService } from './application/suppliers.service';
import { PrismaSuppliersRepository } from './infrastructure/prisma-suppliers.repository';
import { SuppliersController } from './presentation/suppliers.controller';
import { PurchaseOrdersController } from './presentation/purchase-orders.controller';
import { PurchaseOrdersService } from './application/purchase-orders.service';
import { PurchaseOrdersRepository } from './application/purchase-orders.repository';
import { GoodsReceiptsController } from './presentation/goods-receipts.controller';
import { GoodsReceiptsService } from './application/goods-receipts.service';
import { GOODS_RECEIPTS_REPOSITORY } from './application/goods-receipts.port';
import { PrismaGoodsReceiptsRepository } from './infrastructure/prisma-goods-receipts.repository';

import { SupplierPurchasesService } from './application/supplier-purchases.service';
import { SUPPLIER_PURCHASES } from './application/supplier-purchases.port';
import { PrismaSupplierPurchasesRepository } from './infrastructure/prisma-supplier-purchases.repository';
import { SupplierPurchasesController } from './presentation/supplier-purchases.controller';
import { SupplierInvoicesController } from './presentation/supplier-invoices.controller';
import { SupplierInvoicesService } from './application/supplier-invoices.service';
import { SUPPLIER_INVOICES } from './application/supplier-invoices.port';
import { PrismaSupplierInvoicesRepository } from './infrastructure/prisma-supplier-invoices.repository';

import { SupplierPaymentsController } from './presentation/supplier-payments.controller';
import { SupplierPaymentsService } from './application/supplier-payments.service';
import { SUPPLIER_PAYMENTS } from './application/supplier-payments.port';
import { PrismaSupplierPaymentsRepository } from './infrastructure/prisma-supplier-payments.repository';

import { PROCUREMENT_SEARCH } from './application/procurement-search.port';
import { ProcurementSearchService } from './application/procurement-search.service';
import { PrismaProcurementSearchRepository } from './infrastructure/prisma-procurement-search.repository';
import { ProcurementSearchController } from './presentation/procurement-search.controller';

@Module({
  imports: [PrismaModule, IdentityModule],
  controllers: [
    ProcurementSearchController,
    SuppliersController,
    PurchaseOrdersController,
    GoodsReceiptsController,
    SupplierPurchasesController,
    SupplierInvoicesController,
    SupplierPaymentsController,
  ],
  providers: [
    ProcurementSearchService,
    { provide: PROCUREMENT_SEARCH, useClass: PrismaProcurementSearchRepository },
    SupplierPurchasesService,
    { provide: SUPPLIER_PURCHASES, useClass: PrismaSupplierPurchasesRepository },
    SupplierInvoicesService,
    { provide: SUPPLIER_INVOICES, useClass: PrismaSupplierInvoicesRepository },
    SupplierPaymentsService,
    { provide: SUPPLIER_PAYMENTS, useClass: PrismaSupplierPaymentsRepository },
    SuppliersService,
    PurchaseOrdersService,
    PurchaseOrdersRepository,
    GoodsReceiptsService,
    { provide: GOODS_RECEIPTS_REPOSITORY, useClass: PrismaGoodsReceiptsRepository },
    { provide: SUPPLIERS_REPOSITORY, useClass: PrismaSuppliersRepository },
  ],
})
export class ProcurementModule {}
