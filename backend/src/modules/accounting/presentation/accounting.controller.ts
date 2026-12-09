import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { Type } from 'class-transformer';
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
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { AccountingService } from '../application/accounting.service';
import { AccountingExportRenderer } from '../infrastructure/accounting-export.renderer';
import { WHOLE_QUANTITY_MESSAGE, WHOLE_QUANTITY_PATTERN } from '../../inventory/domain/stock-quantity';

class StockOpeningLineDto {
  @IsString()
  @MaxLength(30)
  storeCode!: string;

  @IsString()
  @MaxLength(80)
  productSku!: string;

  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  quantity!: string;

  @IsString()
  @Matches(/^\d{1,16}(\.\d{1,2})?$/)
  value!: string;
}

class StockOpeningDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  effectiveAt!: string;

  @IsString()
  @MaxLength(100)
  reference!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10000)
  @ValidateNested({ each: true })
  @Type(() => StockOpeningLineDto)
  lines!: StockOpeningLineDto[];
}

class AccountingReverseDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  periodId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
  @IsString()
  @MaxLength(10)
  @SwaggerField({ type: String, maxLength: 10 })
  date!: string;
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}

@ApiTags('Comptabilité')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequirePermissions('users.manage')
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly service: AccountingService,
    private readonly exportRenderer: AccountingExportRenderer,
  ) {}

  @Post('stock/opening-valuation')
  @SuccessMessage('Valorisation initiale du stock importée et tracée.')
  importOpeningStock(@Body() dto: StockOpeningDto, @CurrentUserId() actor: string) {
    return this.service.importOpeningStock(dto.effectiveAt, dto.reference, dto.lines, actor);
  }

  @Get('workspace')
  workspace(
    @CurrentUserId() actor: string,
    @Query('periodId', new ParseUUIDPipe({ optional: true })) periodId?: string,
  ) {
    return this.service.workspace(actor, periodId);
  }
  @Get('periods/:id/statements')
  statements(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.statements(id, actor);
  }
  @Get('periods/:id/automation')
  automation(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.automation(id, actor);
  }
  @Get('periods/:id/pending')
  pending(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.pending(id, actor);
  }
  @Post('entries/:id/reverse')
  @SuccessMessage('Écriture comptable contrepassée.')
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AccountingReverseDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.reverse(id, dto.periodId, dto.date, dto.reason, dto.operationKey, actor);
  }
  @Get('periods/:id/entries')
  entries(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
    @Query('accountId', new ParseUUIDPipe({ optional: true })) accountId?: string,
    @Query('cursor', new ParseUUIDPipe({ optional: true })) cursor?: string,
  ) {
    return this.service.entries(id, actor, accountId, cursor);
  }
  @Get('periods/:id/trial-balance')
  balance(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.trialBalance(id, actor);
  }

  @Get('periods/:id/export/pdf')
  @ApiProduces('application/pdf')
  async exportPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
  ): Promise<StreamableFile> {
    const report = await this.service.exportData(id, actor);
    return new StreamableFile(this.exportRenderer.pdf(report), {
      type: 'application/pdf',
      disposition: `attachment; filename="dossier-comptable-${id}.pdf"`,
    });
  }

  @Get('periods/:id/export/xlsx')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportXlsx(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
  ): Promise<StreamableFile> {
    const report = await this.service.exportData(id, actor);
    return new StreamableFile(this.exportRenderer.xlsx(report), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="dossier-comptable-${id}.xlsx"`,
    });
  }
}
