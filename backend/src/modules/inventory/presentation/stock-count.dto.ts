import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { WHOLE_QUANTITY_MESSAGE, WHOLE_QUANTITY_PATTERN } from '../domain/stock-quantity';

export class CountLineDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  productId!: string;

  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: WHOLE_QUANTITY_PATTERN.source })
  counted!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @SwaggerField({ required: false, type: String, maxLength: 500 })
  reason?: string;
}

export class RecordCountDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CountLineDto)
  @SwaggerField({ type: () => [CountLineDto], minItems: 1, maxItems: 100 })
  lines!: CountLineDto[];
}
