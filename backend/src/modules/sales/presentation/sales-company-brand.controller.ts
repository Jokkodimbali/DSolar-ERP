import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequireAnyPermissions } from '../../identity/presentation/access.guard';
import { CompanySettingsService } from '../../settings/application/company-settings.service';

@ApiTags('Documents commerciaux')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('sales')
export class SalesCompanyBrandController {
  constructor(private readonly companySettings: CompanySettingsService) {}

  @Get('company-brand')
  @RequireAnyPermissions('sales.read', 'sales.manage', 'products.read', 'stores.read')
  get() {
    return this.companySettings.documentBrand();
  }
}
