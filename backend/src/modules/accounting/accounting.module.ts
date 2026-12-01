import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { IdentityModule } from '../identity/identity.module';
import { ACCOUNTING } from './application/accounting.port';
import { AccountingService } from './application/accounting.service';
import { AccountingRepository } from './infrastructure/accounting.repository';
import { AccountingController } from './presentation/accounting.controller';
import { AccountingExportRenderer } from './infrastructure/accounting-export.renderer';

import { LedgerAutomationWorker } from './infrastructure/ledger-automation.worker';

@Module({
  imports: [PrismaModule, IdentityModule],
  controllers: [AccountingController],
  providers: [
    AccountingService,
    AccountingExportRenderer,
    LedgerAutomationWorker,
    { provide: ACCOUNTING, useClass: AccountingRepository },
  ],
})
export class AccountingModule {}
