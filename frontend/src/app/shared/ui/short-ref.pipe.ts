import { Pipe, type PipeTransform } from '@angular/core';

const UUID = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/** Un identifiant complet est illisible : on en montre les huit premiers caractères. */
export const shortRef = (value: string): string =>
  value.replace(UUID, (_, start: string) => start.toUpperCase());

@Pipe({ name: 'shortRef', standalone: true })
export class ShortRefPipe implements PipeTransform {
  transform(value: string | null | undefined): string {
    return value ? shortRef(value) : '';
  }
}
