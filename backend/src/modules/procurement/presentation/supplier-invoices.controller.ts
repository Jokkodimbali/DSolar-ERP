import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiProduces,
  ApiProperty as SwaggerField,
  ApiTags,
} from '@nestjs/swagger';
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { MAX_SUPPLIER_INVOICE_BYTES, UploadedSupplierInvoice } from '../domain/supplier-invoice-validation';
import { SupplierInvoicesService } from '../application/supplier-invoices.service';

export class SupplierInvoiceUploadDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  reference!: string;

  @IsDateString()
  @SwaggerField({ type: String, format: 'date' })
  issuedAt!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ required: false, type: String, pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' })
  amount?: string;

  @IsString() @Matches(/^\d{1,16}(?:\.\d{1,2})?$/) amountHt!: string;
  @IsString() @Matches(/^\d{1,16}(?:\.\d{1,2})?$/) taxAmount!: string;
  @IsString() @IsIn(['true', 'false']) taxDeductible!: string;
}

const pdfUploadLimits = {
  limits: { fileSize: MAX_SUPPLIER_INVOICE_BYTES, files: 1, fields: 6, parts: 7 },
};

@ApiTags('Factures fournisseurs')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequirePermissions('users.manage')
@Controller('suppliers')
export class SupplierInvoicesController {
  constructor(private readonly invoices: SupplierInvoicesService) {}

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/invoices')
  @ApiOperation({ summary: 'Lister les factures fournisseur archivées' })
  list(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    return this.invoices.list(supplierId, page, limit);
  }

  @Post(':id/invoices')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Archiver le PDF original d’une facture fournisseur' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['reference', 'issuedAt', 'amount', 'amountHt', 'taxAmount', 'taxDeductible', 'file'],
      properties: {
        reference: { type: 'string', maxLength: 100 },
        issuedAt: { type: 'string', format: 'date' },
        amount: { type: 'string', pattern: '^\\d{1,16}(?:\\.\\d{1,2})?$' },
        amountHt: { type: 'string' },
        taxAmount: { type: 'string' },
        taxDeductible: { type: 'string', enum: ['true', 'false'] },
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file', pdfUploadLimits))
  @SuccessMessage('Facture fournisseur archivée.')
  upload(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @CurrentUserId() actorId: string,
    @Body() body: SupplierInvoiceUploadDto,
    @UploadedFile() file?: UploadedSupplierInvoice,
  ) {
    return this.invoices.upload(supplierId, actorId, body, file);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/invoices/:invoiceId/preview')
  @ApiOperation({ summary: 'Consulter le PDF original d’une facture fournisseur' })
  @ApiProduces('application/pdf')
  async preview(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUserId() actorId: string,
  ) {
    const file = await this.invoices.preview(supplierId, invoiceId, actorId);
    if (!file.data.length) throw new BadRequestException('Archive PDF vide.');
    return new StreamableFile(file.data, {
      type: 'application/pdf',
      disposition: `inline; filename="${file.fileName}"`,
    });
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/invoices/:invoiceId/download')
  @ApiOperation({ summary: 'Télécharger le PDF original d’une facture fournisseur' })
  @ApiProduces('application/pdf')
  async download(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @CurrentUserId() actorId: string,
  ) {
    const file = await this.invoices.download(supplierId, invoiceId, actorId);
    if (!file.data.length) throw new BadRequestException('Archive PDF vide.');
    return new StreamableFile(file.data, {
      type: 'application/pdf',
      disposition: `attachment; filename="${file.fileName}"`,
    });
  }
}
