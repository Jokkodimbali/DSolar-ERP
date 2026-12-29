import { PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import {
  POSITIVE_WHOLE_QUANTITY_PATTERN,
  WHOLE_QUANTITY_MESSAGE,
} from '../../inventory/domain/stock-quantity';

class CustomerReturnLineDto {
  @IsUUID()
  @ApiProperty({ type: String, format: 'uuid' })
  invoiceLineId!: string;

  @IsString()
  @Matches(POSITIVE_WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @ApiProperty({ type: String })
  quantity!: string;
}

export class CustomerReturnDto {
  @IsUUID()
  @ApiProperty({ type: String, format: 'uuid' })
  operationKey!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(500)
  @ApiProperty({ type: String, minLength: 10, maxLength: 500 })
  reason!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CustomerReturnLineDto)
  @ApiProperty({ type: () => [CustomerReturnLineDto] })
  lines!: CustomerReturnLineDto[];

  @IsBoolean()
  @ApiProperty({ type: Boolean })
  restock!: boolean;

  @IsOptional()
  @IsEnum(PaymentMethod)
  @ApiProperty({ enum: PaymentMethod, required: false })
  refundMethod?: PaymentMethod;
}
