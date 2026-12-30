import { ApiBody, ApiConsumes, ApiProduces, ApiProperty as SwaggerField } from '@nestjs/swagger';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { FileInterceptor } from '@nestjs/platform-express';
import { AccessGuard, RequireAdmin, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { PageQueryDto } from '../../../infrastructure/http/page-query.dto';
import { ExpenseCriteria, ExpenseMethod } from '../application/expenses.port';
import { ExpensesService } from '../application/expenses.service';
import {
  MAX_EXPENSE_PROOF_BYTES,
  type ExpenseProofMimeType,
  type UploadedExpenseProof,
} from '../application/expense-proof-validation';

class ExpensesSearchDto extends PageQueryDto {
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  storeId?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'APPROVED', 'PAID', 'CANCELLED', 'REFUNDED'])
  @SwaggerField({ required: false, enum: ['DRAFT', 'APPROVED', 'PAID', 'CANCELLED', 'REFUNDED'] })
  status?: ExpenseCriteria['status'];
}

class ExpensesCategoryDto {
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}

class ExpensesExpenseDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  categoryId!: string;
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  description!: string;
  @IsString()
  @MaxLength(19)
  @SwaggerField({ type: String, maxLength: 19 })
  amount!: string;
  @IsOptional()
  @IsString()
  @MaxLength(19)
  @SwaggerField({ required: false, type: String, maxLength: 19 })
  taxAmount?: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class ExpensesPayDto {
  @IsIn(['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'])
  @SwaggerField({ enum: ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'] })
  method!: ExpenseMethod;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  sessionId?: string;
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @SwaggerField({ required: false, type: String, maxLength: 200 })
  reference?: string;
}

class ExpensesReasonDto {
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500 })
  reason!: string;
}

const proofUploadLimits = { limits: { fileSize: MAX_EXPENSE_PROOF_BYTES, files: 1, fields: 6, parts: 7 } };
const proofExtensions: Record<ExpenseProofMimeType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

@ApiTags('Dépenses')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequireAdmin()
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly service: ExpensesService) {}

  @Get('categories')
  @RequirePermissions('sales.read')
  categories(@CurrentUserId() actor: string) {
    return this.service.categories(actor);
  }

  @Post('categories')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Catégorie de dépense créée.')
  createCategory(@Body() dto: ExpensesCategoryDto, @CurrentUserId() actor: string) {
    return this.service.createCategory(dto.name, actor);
  }

  @Patch('categories/:id')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Catégorie de dépense modifiée.')
  renameCategory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ExpensesCategoryDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.renameCategory(id, dto.name, actor);
  }

  @Get('search')
  @RequirePermissions('sales.read')
  search(@CurrentUserId() actor: string, @Query() query: ExpensesSearchDto) {
    return this.service.search(actor, query);
  }

  @Get('summary')
  @RequirePermissions('sales.read')
  summary(
    @CurrentUserId() actor: string,
    @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string,
  ) {
    return this.service.summary(actor, storeId);
  }

  @Get()
  @RequirePermissions('sales.read')
  list(
    @CurrentUserId() actor: string,
    @Query('storeId', new ParseUUIDPipe({ optional: true })) storeId?: string,
  ) {
    return this.service.list(actor, storeId);
  }

  @Post()
  @RequirePermissions('sales.manage')
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['storeId', 'categoryId', 'description', 'amount', 'operationKey'],
      properties: {
        storeId: { type: 'string', format: 'uuid' },
        categoryId: { type: 'string', format: 'uuid' },
        description: { type: 'string', maxLength: 500 },
        amount: { type: 'string', maxLength: 19 },
        taxAmount: { type: 'string', maxLength: 19 },
        operationKey: { type: 'string', format: 'uuid' },
        proof: {
          type: 'string',
          format: 'binary',
          description: 'PDF ou image JPEG, PNG ou WebP (8 Mo maximum).',
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('proof', proofUploadLimits))
  @SuccessMessage('Dépense enregistrée.')
  create(
    @Body() dto: ExpensesExpenseDto,
    @CurrentUserId() actor: string,
    @UploadedFile() proof?: UploadedExpenseProof,
  ) {
    return this.service.create(dto, actor, proof);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get(':id/proofs')
  @RequirePermissions('sales.read')
  listProofs(@Param('id', ParseUUIDPipe) expenseId: string, @CurrentUserId() actor: string) {
    return this.service.proofs(expenseId, actor);
  }

  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Get(':id/proofs/:proofId/download')
  @RequirePermissions('sales.read')
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
  async downloadProof(
    @Param('id', ParseUUIDPipe) expenseId: string,
    @Param('proofId', ParseUUIDPipe) proofId: string,
    @CurrentUserId() actor: string,
  ) {
    const proof = await this.service.downloadProof(expenseId, proofId, actor);
    if (!proof.data.length) throw new BadRequestException('Justificatif de dépense vide.');
    const filename = `justificatif-depense-${proof.id}.${proofExtensions[proof.mimeType]}`;
    return new StreamableFile(proof.data, {
      type: proof.mimeType,
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Post(':id/approve')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Dépense approuvée.')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.approve(id, actor);
  }

  @Post(':id/pay')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Dépense réglée.')
  pay(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpensesPayDto, @CurrentUserId() actor: string) {
    return this.service.pay(id, dto, actor);
  }

  @Post(':id/cancel')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Dépense annulée.')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExpensesReasonDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.cancel(id, dto.reason, actor);
  }

  @Post(':id/refund')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Remboursement de dépense enregistré.')
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExpensesReasonDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.refund(id, dto.reason, actor);
  }
}
