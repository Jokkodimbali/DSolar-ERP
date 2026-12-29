import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/** PostgreSQL refuse le caractère nul : mieux vaut un refus clair qu’une erreur technique. */
function containsNul(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).some(containsNul);
}

@Injectable()
export class RejectNulPipe implements PipeTransform {
  transform(value: unknown): unknown {
    if (containsNul(value)) throw new BadRequestException('La saisie contient un caractère interdit.');
    return value;
  }
}
