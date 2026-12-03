import { Module } from '@nestjs/common';
import { StockCountService } from './application/stock-count.service';
import { STOCK_COUNT_REPOSITORY } from './application/stock-count.port';
import { PrismaStockCountRepository } from './infrastructure/prisma-stock-count.repository';
import { StockCountController } from './presentation/stock-count.controller';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { IdentityModule } from '../identity/identity.module';
import { SettingsModule } from '../settings/settings.module';
import { TransfersService } from './application/transfers.service';
import { TRANSFER_REPOSITORY } from './application/transfers.port';
import { PrismaTransfersRepository } from './infrastructure/prisma-transfers.repository';
import { TransfersController } from './presentation/transfers.controller';
import { InventoryService } from './application/inventory.service';
import { INVENTORY_REPOSITORY } from './application/inventory.port';
import { PrismaInventoryRepository } from './infrastructure/prisma-inventory.repository';
import { InventoryController } from './presentation/inventory.controller';
import { InventoryCountExportRenderer } from './infrastructure/inventory-count-export.renderer';
@Module({
  imports: [PrismaModule, IdentityModule, SettingsModule],
  controllers: [InventoryController, TransfersController, StockCountController],
  providers: [
    InventoryService,
    StockCountService,
    InventoryCountExportRenderer,
    { provide: STOCK_COUNT_REPOSITORY, useClass: PrismaStockCountRepository },
    TransfersService,
    { provide: TRANSFER_REPOSITORY, useClass: PrismaTransfersRepository },
    { provide: INVENTORY_REPOSITORY, useClass: PrismaInventoryRepository },
  ],
})
export class InventoryModule {}
