import { Pipe, type PipeTransform } from '@angular/core';

/** Accord en français : le pluriel commence à 2 (« 0 alerte », « 1 alerte », « 2 alertes »). */
export function plural(count: string | number, singular: string, many = singular + 's'): string {
  return Math.abs(Number(count)) >= 2 ? many : singular;
}

@Pipe({ name: 'plural', standalone: true })
export class PluralPipe implements PipeTransform {
  transform(count: string | number | null | undefined, singular: string, many?: string): string {
    return plural(count ?? 0, singular, many);
  }
}
