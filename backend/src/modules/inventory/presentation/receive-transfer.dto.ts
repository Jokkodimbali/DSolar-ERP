import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsString,
  IsUUID,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { WHOLE_QUANTITY_MESSAGE, WHOLE_QUANTITY_PATTERN } from '../domain/stock-quantity';
export class ReceiveTransferLineDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) lineId!: string;
  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: WHOLE_QUANTITY_PATTERN.source })
  received!: string;
  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: WHOLE_QUANTITY_PATTERN.source })
  damaged!: string;
  @IsString()
  @Matches(WHOLE_QUANTITY_PATTERN, { message: WHOLE_QUANTITY_MESSAGE })
  @SwaggerField({ type: String, pattern: WHOLE_QUANTITY_PATTERN.source })
  missing!: string;
}
export class ReceiveTransferDto {
  @IsUUID() @SwaggerField({ type: String, format: 'uuid' }) operationKey!: string;
  @IsBoolean() @SwaggerField({ type: Boolean }) finalize!: boolean;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceiveTransferLineDto)
  @SwaggerField({ type: () => [ReceiveTransferLineDto], minItems: 1, maxItems: 100 })
  lines!: ReceiveTransferLineDto[];
}
