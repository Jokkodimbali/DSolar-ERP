import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { SalesRecordsService } from '../application/sales-records.service';

@ApiTags('Tickets et archives commerciales')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequirePermissions('sales.read')
@Controller('sales-records')
export class SalesRecordsController {
  constructor(private readonly records: SalesRecordsService) {}

  @Get('tickets')
  tickets(@Query('day') day: string, @CurrentUserId() actorId: string) {
    return this.records.tickets(day, actorId);
  }

  @Get('tickets/:id')
  ticket(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.records.ticket(id, actorId);
  }

  @Post('tickets/sync')
  @RequirePermissions('sales.manage')
  syncTickets(@CurrentUserId() actorId: string) {
    return this.records.syncTickets(actorId);
  }

  @Post('tickets/proforma/:id')
  @RequirePermissions('sales.manage')
  proformaTicket(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.records.proformaTicket(id, actorId);
  }

  @Post('tickets/order/:id')
  @RequirePermissions('sales.manage')
  orderTicket(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.records.orderTicket(id, actorId);
  }

  @Get('archives')
  archives(@CurrentUserId() actorId: string) {
    return this.records.archives(actorId);
  }

  @Post('archives/sync')
  @RequirePermissions('sales.manage')
  syncArchives(@CurrentUserId() actorId: string) {
    return this.records.syncArchives(actorId);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('archives/:id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    const { content, filename } = await this.records.archivedPdf(id, actorId);
    return new StreamableFile(content, {
      type: 'application/pdf',
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
