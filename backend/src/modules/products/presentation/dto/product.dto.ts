import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { ApiProperty, ApiPropertyOptional, PartialType, OmitType } from '@nestjs/swagger';
import type { ProductAttributes } from '../../domain/product-attributes';
import {
  IsBoolean,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
export class CreateProductDto {
  // Compatibilité avec les anciennes versions du frontend : le service ignore toujours ce champ.
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sku?: string;

  @ApiProperty({ example: 'Panneau solaire 550 W' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @SwaggerField({ type: String, maxLength: 200 })
  name!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @SwaggerField({ required: false, type: String })
  description?: string | null;
  @ApiPropertyOptional({ type: Object, description: 'Caractéristiques techniques du matériel.' })
  @IsOptional()
  @IsObject()
  attributes?: ProductAttributes;
  @ApiPropertyOptional({
    example: '125000.00',
    description: 'Tarif de vente initial pour une nouvelle référence.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/)
  initialSalePrice?: string;
  @ApiPropertyOptional({ example: '95000.00', description: 'Coût d’achat de référence initial, facultatif.' })
  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/)
  initialPurchasePrice?: string;
  @ApiPropertyOptional({ example: 'PIECE' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(40)
  @SwaggerField({ required: false, type: String, maxLength: 40 })
  unit?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid', nullable: true })
  categoryId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid', nullable: true })
  brandId?: string | null;
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid', nullable: true })
  taxRegimeId?: string | null;
  @ApiPropertyOptional()
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsBoolean()
  @SwaggerField({ required: false, type: Boolean })
  isSolarPlant?: boolean;
}
export class UpdateProductDto extends PartialType(
  OmitType(CreateProductDto, ['sku', 'initialSalePrice', 'initialPurchasePrice'] as const),
  {
    skipNullProperties: false,
  },
) {}
