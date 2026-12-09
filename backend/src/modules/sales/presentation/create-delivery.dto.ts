import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  Matches,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { POSITIVE_WHOLE_QUANTITY_PATTERN } from '../../inventory/domain/stock-quantity';

export class DeliveryLineDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  productId!: string;

  @Matches(POSITIVE_WHOLE_QUANTITY_PATTERN, {
    message: 'La quantité doit être un entier strictement positif.',
  })
  @SwaggerField({
    type: String,
    pattern: POSITIVE_WHOLE_QUANTITY_PATTERN.source,
  })
  quantity!: string;
}

export class CreateDeliveryDto {
  @IsOptional()
  @IsUUID('4')
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  operationKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DeliveryLineDto)
  @SwaggerField({ type: () => [DeliveryLineDto], minItems: 1, maxItems: 100 })
  lines!: DeliveryLineDto[];
}
