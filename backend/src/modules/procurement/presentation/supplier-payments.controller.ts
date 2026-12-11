import { Body, Controller, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty as SwaggerField, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { SupplierPaymentsService } from '../application/supplier-payments.service';

const methods = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'] as const;

export class SupplierPaymentDto {
  @IsString()
  @Matches(/^\d{1,16}(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String })
  amount!: string;

  @IsIn(methods)
  @SwaggerField({ enum: methods })
  method!: (typeof methods)[number];

  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  sessionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SwaggerField({ required: false, type: String, maxLength: 200 })
  reference?: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

export class SupplierPaymentReversalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}

@ApiTags('Paiements fournisseurs')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequirePermissions('users.manage')
@Controller('suppliers/:id/invoices/:invoiceId/payments')
export class SupplierPaymentsController {
  constructor(private readonly payments: SupplierPaymentsService) {}

  @Post()
  @ApiOperation({ summary: 'Enregistrer le paiement d’une facture fournisseur' })
  @SuccessMessage('Paiement fournisseur enregistré.')
  pay(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() body: SupplierPaymentDto,
    @CurrentUserId() actorId: string,
  ) {
    return this.payments.pay(supplierId, invoiceId, body, actorId);
  }

  @Post(':paymentId/reversal')
  @ApiOperation({ summary: 'Annuler un paiement fournisseur' })
  @SuccessMessage('Paiement fournisseur annulé.')
  reverse(
    @Param('id', ParseUUIDPipe) supplierId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @Body() body: SupplierPaymentReversalDto,
    @CurrentUserId() actorId: string,
  ) {
    return this.payments.reverse(supplierId, invoiceId, paymentId, body.reason, actorId);
  }
}
