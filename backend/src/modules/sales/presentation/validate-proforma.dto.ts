import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { CALENDAR_DAY } from '../application/calendar-day';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';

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

  /** Date promise pour le solde d’un paiement en deux tranches. */
  @IsOptional()
  @Matches(CALENDAR_DAY)
  @SwaggerField({ required: false, type: String, example: '2027-01-31' })
  balanceDueAt?: string;

  /** Lignes affichées à l’écran : refuse l’action si un collègue a modifié le devis depuis. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  @SwaggerField({ required: false, type: [String], format: 'uuid' })
  seenLineIds?: string[];
}
