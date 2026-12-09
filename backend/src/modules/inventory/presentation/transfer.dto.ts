import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { POSITIVE_WHOLE_QUANTITY_PATTERN, WHOLE_QUANTITY_MESSAGE } from '../domain/stock-quantity';
export class TransferLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) productId!: string;
  @IsString()
  @Matches(POSITIVE_WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: POSITIVE_WHOLE_QUANTITY_PATTERN.source })
  quantity!: string;
}
export class CreateTransferDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) originId!: string;
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) destinationId!: string;
  @IsString() @Length(3, 60) @SwaggerField({ type: String, minLength: 3, maxLength: 60 }) number!: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  @SwaggerField({ type: () => [TransferLineDto], minItems: 1, maxItems: 100 })
  lines!: TransferLineDto[];
}
