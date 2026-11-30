import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID, Matches, ValidateNested } from 'class-validator';

export class InvoiceLineUpdateDto {
  @IsUUID()
  @SwaggerField({ type: String, format: 'uuid' })
  id!: string;

  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String, pattern: '^(?:0|[1-9]\\d{0,15})(?:\\.\\d{1,2})?$' })
  unitPrice!: string;

  @Matches(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/)
  @SwaggerField({ type: String, pattern: '^(?:0|[1-9]\\d{0,15})(?:\\.\\d{1,2})?$' })
  discount!: string;

  @Matches(/^(?:0|[1-9]\d{0,2})(?:\.\d{1,4})?$/)
  @SwaggerField({ type: String, pattern: '^(?:0|[1-9]\\d{0,2})(?:\\.\\d{1,4})?$' })
  taxRate!: string;
}

export class UpdateInvoiceDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineUpdateDto)
  @SwaggerField({ type: () => [InvoiceLineUpdateDto], minItems: 1, maxItems: 100 })
  lines!: InvoiceLineUpdateDto[];
}
