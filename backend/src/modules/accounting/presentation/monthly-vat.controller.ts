import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { MonthlyVatService } from '../application/monthly-vat.service';

@ApiTags('Déclaration mensuelle de TVA')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('accounting/vat')
export class MonthlyVatController {
  constructor(private readonly vat: MonthlyVatService) {}

  @Get('monthly')
  @RequirePermissions('users.manage')
  statement(@Query('month') month: string) {
    return this.vat.statement(month);
  }
}
