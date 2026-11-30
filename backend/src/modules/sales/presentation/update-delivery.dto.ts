import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, Matches, ValidateNested } from 'class-validator';

export class DeliveryUpdateLineDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  storeId!: string;

  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  productId!: string;

  @Matches(/^(?!(?:0)(?:\.0{1,3})?$)(?:0|[1-9]\d{0,14})(?:\.\d{1,3})?$/)
  @SwaggerField({ type: String, pattern: '^(?!(?:0)(?:\\.0{1,3})?$)(?:0|[1-9]\\d{0,14})(?:\\.\\d{1,3})?$' })
  quantity!: string;
}

export class UpdateDeliveryDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DeliveryUpdateLineDto)
  @SwaggerField({ type: () => [DeliveryUpdateLineDto], minItems: 1, maxItems: 100 })
  lines!: DeliveryUpdateLineDto[];
}
