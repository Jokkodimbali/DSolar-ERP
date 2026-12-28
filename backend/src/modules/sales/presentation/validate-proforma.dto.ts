import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, Matches, ValidateIf } from 'class-validator';

/** Encaissement saisi à la validation d'un devis ; sans `mode`, la validation n'encaisse rien. */
export class ValidateProformaDto {
  @IsOptional()
  @IsIn(['FULL', 'PARTIAL'])
  @SwaggerField({ required: false, enum: ['FULL', 'PARTIAL'] })
  mode?: 'FULL' | 'PARTIAL';

  @ValidateIf((input: ValidateProformaDto) => !!input.mode)
  @IsEnum(PaymentMethod)
  @SwaggerField({ required: false, enum: PaymentMethod })
  method?: PaymentMethod;

  @ValidateIf((input: ValidateProformaDto) => input.mode === 'PARTIAL')
  @Matches(/^(?!(?:0)(?:\.0{1,2})?$)(?:0|[1-9]\d*)(?:\.\d{1,2})?$/)
  @SwaggerField({ required: false, type: String })
  amount?: string;
}
