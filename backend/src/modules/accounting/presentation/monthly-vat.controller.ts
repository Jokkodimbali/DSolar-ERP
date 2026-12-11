import { Body, Controller, Get, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiProperty as SwaggerField, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { loadCompanyDocumentBrand } from '../../../shared/company-document-brand';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { MonthlyVatService } from '../application/monthly-vat.service';
import { VatPaymentService } from '../application/vat-payment.service';
import { vatPdf, vatXlsx } from '../infrastructure/vat-export.renderer';

// La TVA se verse à la banque, par chèque ou par monnaie électronique.
const methods = ['BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'] as const;

export class VatPaymentDto {
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String })
  amount!: string;

  @IsIn(methods)
  @SwaggerField({ enum: methods })
  method!: (typeof methods)[number];

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reference!: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

@ApiTags('Déclaration mensuelle de TVA')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequirePermissions('users.manage')
@Controller('accounting/vat')
export class MonthlyVatController {
  constructor(
    private readonly vat: MonthlyVatService,
    private readonly payments: VatPaymentService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('monthly')
  statement(@Query('month') month: string) {
    return this.vat.statement(month);
  }

  @Get('monthly/export/pdf')
  @ApiProduces('application/pdf')
  async exportPdf(@Query('month') month: string): Promise<StreamableFile> {
    const data = await this.vat.statement(month);
    return new StreamableFile(vatPdf(await loadCompanyDocumentBrand(this.prisma), data), {
      type: 'application/pdf',
      disposition: `attachment; filename="tva-${data.month}.pdf"`,
    });
  }

  @Get('monthly/export/xlsx')
  @ApiProduces('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  async exportXlsx(@Query('month') month: string): Promise<StreamableFile> {
    const data = await this.vat.statement(month);
    return new StreamableFile(vatXlsx(await loadCompanyDocumentBrand(this.prisma), data), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="tva-${data.month}.xlsx"`,
    });
  }

  @Post('payments')
  @SuccessMessage('Versement de TVA enregistré.')
  pay(@Body() body: VatPaymentDto, @CurrentUserId() actorId: string) {
    return this.payments.pay(body, actorId);
  }
}
