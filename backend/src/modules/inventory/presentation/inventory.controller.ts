import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { InventoryService } from '../application/inventory.service';
import { PageQueryDto } from '../../../infrastructure/http/page-query.dto';
import { StockSearchDto } from './stock-search.dto';
import { AdjustStockDto } from './adjust-stock.dto';
import { AssignProductsDto } from './assign-products.dto';

@ApiTags('Stocks')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}
  @Get('stores/:storeId/stock')
  @RequirePermissions('inventory.read')
  listStoreStock(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUserId() actorId: string) {
    return this.inventory.listStoreStock(storeId, actorId);
  }
  @Get('stores/:storeId/stock/search')
  @RequirePermissions('inventory.read')
  searchStock(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentUserId() actorId: string,
    @Query() query: StockSearchDto,
  ) {
    return this.inventory.searchStock(storeId, actorId, query);
  }
  @Get('stores/:storeId/movements/search')
  @RequirePermissions('inventory.read')
  movements(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentUserId() actorId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.inventory.movements(storeId, actorId, query);
  }
  @Get('stores/:storeId/summary')
  @RequirePermissions('inventory.read')
  summary(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUserId() actorId: string) {
    return this.inventory.stockSummary(storeId, actorId);
  }
  @Get('stores/:storeId/alerts')
  @RequirePermissions('inventory.read')
  alerts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentUserId() actorId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.inventory.stockAlerts(storeId, actorId, query);
  }
  @Get('stores/:storeId/products/:productId')
  @RequirePermissions('inventory.read')
  balance(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @CurrentUserId() actorId: string,
  ) {
    return this.inventory.balance(storeId, productId, actorId);
  }
  @Post('stores/:storeId/products/assign')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Produits affectés au magasin.')
  assignProducts(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() dto: AssignProductsDto,
    @CurrentUserId() actorId: string,
  ) {
    return this.inventory.assignProductsToStore(storeId, dto.productIds, actorId);
  }
  @Post('adjustments')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Ajustement de stock enregistré.')
  adjust(@Body() dto: AdjustStockDto, @CurrentUserId() actorId: string) {
    return this.inventory.adjust({ ...dto, actorId });
  }
}
