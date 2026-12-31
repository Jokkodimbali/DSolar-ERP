import { SALES_REPORT_REPOSITORY } from './application/sales-report.port';
import { SalesReportService } from './application/sales-report.service';
import { PrismaSalesReportRepository } from './infrastructure/prisma-sales-report.repository';
import { SalesReportController } from './presentation/sales-report.controller';
import { Module } from '@nestjs/common';
import { CREDIT_NOTES_REPOSITORY } from './application/credit-notes.port';
import { CreditNotesService } from './application/credit-notes.service';
import { PrismaCreditNotesRepository } from './infrastructure/prisma-credit-notes.repository';
import { CreditNotesController } from './presentation/credit-notes.controller';
import { PAYMENTS_REPOSITORY } from './application/payments.port';
import { PaymentsService } from './application/payments.service';
import { PrismaPaymentsRepository } from './infrastructure/prisma-payments.repository';
import { PaymentsController } from './presentation/payments.controller';
import { INVOICES_REPOSITORY } from './application/invoices.port';
import { InvoicesService } from './application/invoices.service';
import { PrismaInvoicesRepository } from './infrastructure/prisma-invoices.repository';
import { InvoicesController } from './presentation/invoices.controller';
import { DELIVERIES_REPOSITORY } from './application/deliveries.port';
import { DeliveriesService } from './application/deliveries.service';
import { PrismaDeliveriesRepository } from './infrastructure/prisma-deliveries.repository';
import { DeliveriesController } from './presentation/deliveries.controller';
import { ORDERS_REPOSITORY } from './application/orders.port';
import { OrdersService } from './application/orders.service';
import { PrismaOrdersRepository } from './infrastructure/prisma-orders.repository';
import { OrdersController } from './presentation/orders.controller';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { IdentityModule } from '../identity/identity.module';
import { CUSTOMERS_REPOSITORY } from './application/customers.port';
import { CustomersService } from './application/customers.service';
import { PrismaCustomersRepository } from './infrastructure/prisma-customers.repository';
import { CustomersController } from './presentation/customers.controller';
import { ProformasController } from './presentation/proformas.controller';
import { ProformasService } from './application/proformas.service';
import { PROFORMAS_REPOSITORY } from './application/proformas.port';
import { PrismaProformasRepository } from './infrastructure/prisma-proformas.repository';

import { SalesDocumentsController } from './presentation/sales-documents.controller';
import { SalesDocumentsService } from './application/sales-documents.service';
import { SALES_DOCUMENTS, SALES_PDF } from './application/sales-documents.port';
import { PrismaSalesDocumentsRepository } from './infrastructure/prisma-sales-documents.repository';
import { SalesPdfRenderer } from './infrastructure/sales-pdf.renderer';

import { COMMERCIAL_SEARCH } from './application/commercial-search.port';
import { CommercialSearchService } from './application/commercial-search.service';
import { PrismaCommercialSearchRepository } from './infrastructure/prisma-commercial-search.repository';
import { CommercialSearchController } from './presentation/commercial-search.controller';
import { SalesCompanyBrandController } from './presentation/sales-company-brand.controller';
import { SettingsModule } from '../settings/settings.module';
import { SalesRecordsService } from './application/sales-records.service';
import { SalesRecordsController } from './presentation/sales-records.controller';
import { CommercialWorkspaceController } from './presentation/commercial-workspace.controller';
import { CommercialWorkspaceService } from './application/commercial-workspace.service';
import { CommercialAlertsWorker } from './infrastructure/commercial-alerts.worker';

import { SiteOrdersController } from './presentation/site-orders.controller';
import { SiteOrdersService } from './application/site-orders.service';

@Module({
  imports: [PrismaModule, IdentityModule, SettingsModule],
  controllers: [
    CommercialWorkspaceController,
    CommercialSearchController,
    SalesDocumentsController,
    CustomersController,
    ProformasController,
    OrdersController,
    DeliveriesController,
    InvoicesController,
    PaymentsController,
    CreditNotesController,
    SalesReportController,
    SalesCompanyBrandController,
    SalesRecordsController,
    SiteOrdersController,
  ],
  providers: [
    SiteOrdersService,
    CommercialWorkspaceService,
    CommercialAlertsWorker,
    CommercialSearchService,
    { provide: COMMERCIAL_SEARCH, useClass: PrismaCommercialSearchRepository },
    SalesDocumentsService,
    SalesRecordsService,
    { provide: SALES_DOCUMENTS, useClass: PrismaSalesDocumentsRepository },
    { provide: SALES_PDF, useClass: SalesPdfRenderer },
    CustomersService,
    OrdersService,
    DeliveriesService,
    InvoicesService,
    PaymentsService,
    CreditNotesService,
    SalesReportService,
    { provide: SALES_REPORT_REPOSITORY, useClass: PrismaSalesReportRepository },
    { provide: CREDIT_NOTES_REPOSITORY, useClass: PrismaCreditNotesRepository },
    { provide: PAYMENTS_REPOSITORY, useClass: PrismaPaymentsRepository },
    { provide: INVOICES_REPOSITORY, useClass: PrismaInvoicesRepository },
    { provide: DELIVERIES_REPOSITORY, useClass: PrismaDeliveriesRepository },
    { provide: ORDERS_REPOSITORY, useClass: PrismaOrdersRepository },
    ProformasService,
    { provide: PROFORMAS_REPOSITORY, useClass: PrismaProformasRepository },
    { provide: CUSTOMERS_REPOSITORY, useClass: PrismaCustomersRepository },
  ],
})
export class SalesModule {}
