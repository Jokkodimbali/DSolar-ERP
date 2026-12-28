import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { PageQueryDto } from '../../../infrastructure/http/page-query.dto';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { StockCountService } from '../application/stock-count.service';
import { RecordCountDto } from './stock-count.dto';
import { InventoryCountExportRenderer } from '../infrastructure/inventory-count-export.renderer';

@ApiTags('Inventaires physiques')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('inventory/counts')
export class StockCountController {
  constructor(
    private readonly counts: StockCountService,
    private readonly exportRenderer: InventoryCountExportRenderer,
  ) {}

  @Post('stores/:storeId')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Inventaire ouvert.')
  start(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUserId() actorId: string) {
    return this.counts.start(storeId, actorId);
  }

  @Get('stores/:storeId/search')
  @RequirePermissions('inventory.read')
  list(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @CurrentUserId() actorId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.counts.list(storeId, actorId, query);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actorId: string,
    @Query() query: PageQueryDto,
  ) {
    return this.counts.get(id, actorId, query);
  }

  @Get(':id/export/pdf')
  @RequirePermissions('inventory.manage')
  @ApiProduces('application/pdf')
  async exportPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actorId: string,
  ): Promise<StreamableFile> {
    const report = await this.counts.exportData(id, actorId);
    return new StreamableFile(this.exportRenderer.pdf(report), {
      type: 'application/pdf',
      disposition: `attachment; filename="inventaire-${id.slice(0, 8)}.pdf"`,
    });
  }

  @Get(':id/export/xlsx')
  @RequirePermissions('inventory.manage')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportXlsx(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actorId: string,
  ): Promise<StreamableFile> {
    const report = await this.counts.exportData(id, actorId);
    return new StreamableFile(this.exportRenderer.xlsx(report), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="inventaire-${id.slice(0, 8)}.xlsx"`,
    });
  }

  @Post(':id/lines')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Quantités comptées enregistrées.')
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordCountDto,
    @CurrentUserId() actorId: string,
  ) {
    return this.counts.record(id, actorId, dto.lines);
  }

  @Post(':id/cancel')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Inventaire annulé.')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.counts.cancel(id, actorId);
  }

  @Post(':id/validate')
  @RequirePermissions('inventory.manage')
  @SuccessMessage('Inventaire validé et stock mis à jour.')
  validate(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.counts.validate(id, actorId);
  }
}
