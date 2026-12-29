import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { ProformasService } from '../application/proformas.service';
import { MAX_WHOLE_QUANTITY, WHOLE_QUANTITY_MESSAGE } from '../../inventory/domain/stock-quantity';

class ProformasProformaLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) productId!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) storeId!: string;
  @IsInt({ message: WHOLE_QUANTITY_MESSAGE })
  @Min(1)
  @Max(MAX_WHOLE_QUANTITY)
  @SwaggerField({ type: Number, minimum: 1, maximum: MAX_WHOLE_QUANTITY })
  quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) unitPrice!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @SwaggerField({ type: Number, minimum: 0 }) discount!: number;
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(100)
  @SwaggerField({ type: Number, minimum: 0, maximum: 100 })
  taxRate!: number;
}
class ProformasCreateProformaDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @SwaggerField({ required: false, type: String, maxLength: 100 })
  number?: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) customerId!: string;
  @IsOptional()
  @IsDateString()
  @SwaggerField({ required: false, type: String, format: 'date-time' })
  expiresAt?: string;
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999999999)
  @SwaggerField({ required: false, type: Number, minimum: 0 })
  installation?: number;
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProformasProformaLineDto)
  @SwaggerField({ type: () => [ProformasProformaLineDto], minItems: 1 })
  lines!: ProformasProformaLineDto[];
}
class ProformasUpdateProformaDto extends ProformasCreateProformaDto {
  /** Lignes affichées à l’écran : refuse l’action si un collègue a modifié le devis depuis. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  @SwaggerField({ required: false, type: [String], format: 'uuid' })
  seenLineIds?: string[];
}
@ApiTags('Devis proforma')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('proformas')
export class ProformasController {
  constructor(private readonly proformas: ProformasService) {}
  @Get()
  @RequirePermissions('sales.read')
  list(@CurrentUserId() actorId: string) {
    return this.proformas.list(actorId);
  }
  @Get(':id')
  @RequirePermissions('sales.read')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.proformas.get(id, actorId);
  }
  @Post()
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma créé avec succès.')
  create(@Body() dto: ProformasCreateProformaDto, @CurrentUserId() actorId: string) {
    return this.proformas.create(dto, actorId);
  }
  @Post(':id/issue')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma émis avec succès.')
  issue(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.proformas.issue(id, actorId);
  }

  @Put(':id')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma mis à jour.')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProformasUpdateProformaDto,
    @CurrentUserId() actorId: string,
  ) {
    return this.proformas.update(id, dto, actorId);
  }
  @Post(':id/accept')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma accepté.')
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.proformas.accept(id, actorId);
  }
  @Post(':id/cancel')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma annulé.')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.proformas.cancel(id, actorId);
  }
  @Post(':id/expire')
  @RequirePermissions('sales.manage')
  @SuccessMessage('Devis proforma expiré.')
  expire(@Param('id', ParseUUIDPipe) id: string, @CurrentUserId() actorId: string) {
    return this.proformas.expire(id, actorId);
  }
}
