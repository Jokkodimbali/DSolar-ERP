import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { PublicRoute } from '../../identity/presentation/route-policy';
import { SiteOrdersService } from '../application/site-orders.service';
import { SiteKeyGuard } from './site-key.guard';
import { SiteOrderDto } from './site-order.dto';

@ApiTags('Commandes du site')
@ApiHeader({ name: 'x-site-key', required: true })
@UseGuards(SiteKeyGuard)
@Controller('integrations/site/orders')
export class SiteOrdersController {
  constructor(private readonly orders: SiteOrdersService) {}

  @Post()
  @PublicRoute()
  receive(@Body() input: SiteOrderDto) {
    return this.orders.receive(input);
  }

  @Get(':reference')
  @PublicRoute()
  status(@Param('reference', ParseUUIDPipe) reference: string) {
    return this.orders.status(reference);
  }

  @Get(':reference/document')
  @PublicRoute()
  @Header('Cache-Control', 'private, no-store')
  async document(@Param('reference', ParseUUIDPipe) reference: string) {
    return new StreamableFile(await this.orders.document(reference), {
      type: 'application/pdf',
      disposition: 'attachment; filename="commande-' + reference + '.pdf"',
    });
  }
}
