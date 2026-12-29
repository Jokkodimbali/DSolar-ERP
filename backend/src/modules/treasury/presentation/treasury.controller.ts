import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AccessGuard, RequireAdmin, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { PageQueryDto } from '../../../infrastructure/http/page-query.dto';
import { TreasuryService } from '../application/treasury.service';

class TreasuryRegisterDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}
class TreasuryRegisterNameDto {
  @IsString()
  @MaxLength(100)
  @SwaggerField({ type: String, maxLength: 100 })
  name!: string;
}
class TreasuryAmountDto {
  @IsString()
  @MaxLength(20)
  @SwaggerField({ type: String, maxLength: 20 })
  amount!: string;
}
class TreasuryOpeningDto extends TreasuryAmountDto {
  /** Obligatoire quand le fond diffère du montant compté à la dernière fermeture. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ type: String, maxLength: 500, required: false })
  reason?: string;
}
class TreasuryMovementDto extends TreasuryAmountDto {
  @IsString()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reason!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryOperationDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryTransferDto extends TreasuryAmountDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  destinationId!: string;
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  operationKey!: string;
}

class TreasuryReverseDto extends TreasuryOperationDto {
  @IsString()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  reason!: string;
}

class TreasuryReconcileDto extends TreasuryOperationDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  paymentId!: string;
}

@ApiTags('Trésorerie')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@RequireAdmin()
@Controller('treasury')
export class TreasuryController {
  constructor(private readonly service: TreasuryService) {}

  @Get('registers')
  @RequirePermissions('sales.read')
  list(@CurrentUserId() actor: string) {
    return this.service.list(actor);
  }

  @Get('registers/:id/sessions')
  @RequirePermissions('sales.read')
  sessions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
    @Query() query: PageQueryDto,
  ) {
    return this.service.sessions(id, actor, query);
  }

  @Get('sessions/:id/movements')
  @RequirePermissions('sales.read')
  movements(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
    @Query() query: PageQueryDto,
  ) {
    return this.service.movements(id, actor, query);
  }

  @Get('sessions/:id/reconciliation-candidates')
  @RequirePermissions('sales.read')
  candidates(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUserId() actor: string,
    @Query() query: PageQueryDto,
  ) {
    return this.service.candidates(id, actor, query);
  }

  @Post('registers')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Caisse créée.')
  create(@Body() dto: TreasuryRegisterDto, @CurrentUserId() actor: string) {
    return this.service.create(dto.storeId, dto.name, actor);
  }

  @Patch('registers/:id')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Caisse modifiée.')
  renameRegister(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryRegisterNameDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.rename(id, dto.name, actor);
  }

  @Post('registers/:id/open')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Session de caisse ouverte.')
  open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryOpeningDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.open(id, dto.amount, actor, dto.reason);
  }

  @Post('sessions/:id/movements')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Mouvement de caisse enregistré.')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryMovementDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.move(id, dto.amount, dto.reason, dto.operationKey, actor);
  }

  @Get('sessions/:id/summary')
  @RequirePermissions('sales.read')
  summary(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actor: string) {
    return this.service.summary(id, actor);
  }

  @Post('sessions/:id/transfer')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Transfert de trésorerie enregistré.')
  transfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryTransferDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.transfer(id, dto.destinationId, dto.amount, dto.operationKey, actor);
  }

  @Post('movements/:id/reverse')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Mouvement de caisse contrepassé.')
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryReverseDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.reverse(id, dto.reason, dto.operationKey, actor);
  }

  @Post('sessions/:id/reconcile')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Encaissement rapproché avec la caisse.')
  reconcile(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryReconcileDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.reconcile(id, dto.paymentId, dto.operationKey, actor);
  }

  @Post('sessions/:id/close')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Session de caisse clôturée.')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TreasuryAmountDto,
    @CurrentUserId() actor: string,
  ) {
    return this.service.close(id, dto.amount, actor);
  }
}
