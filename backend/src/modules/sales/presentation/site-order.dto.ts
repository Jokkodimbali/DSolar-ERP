import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

class SiteCustomerDto {
  @IsString() @MinLength(2) @MaxLength(180) name!: string;
  @IsEmail() @MaxLength(254) email!: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
}

class SiteLineDto {
  @IsString() @MinLength(1) @MaxLength(80) sku!: string;
  @IsInt() @Min(1) @Max(100_000) quantity!: number;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) unitPriceTtc!: number;
}

export class SiteOrderDto {
  @IsUUID() siteOrderId!: string;
  @ValidateNested() @Type(() => SiteCustomerDto) customer!: SiteCustomerDto;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SiteLineDto)
  lines!: SiteLineDto[];
}
