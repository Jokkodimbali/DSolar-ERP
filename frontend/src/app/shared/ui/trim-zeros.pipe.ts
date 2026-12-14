import { Pipe, type PipeTransform } from '@angular/core';

/** « 1.000 » se lit « mille » : on retire les zéros décimaux inutiles à l’affichage. */
export const trimZeros = (value: string): string => value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

@Pipe({ name: 'trimZeros', standalone: true })
export class TrimZerosPipe implements PipeTransform {
  transform(value: string | number | null | undefined): string {
    return value === null || value === undefined ? '' : trimZeros(String(value));
  }
}
