import '@angular/compiler';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { isConflict, isRefused } from './http-error';

describe('isRefused', () => {
  it('distingue un refus du serveur d’une réponse incertaine', () => {
    const status = (value: number) => isRefused(new HttpErrorResponse({ status: value }));
    // Refus certain : rien n’est enregistré, la saisie peut être corrigée.
    expect([400, 409].map(status)).toEqual([true, true]);
    // Coupure ou panne : la demande a pu aboutir, il faut la rejouer à l’identique.
    expect([0, 500, 504].map(status)).toEqual([false, false, false]);
    expect(isRefused(new Error('Délai dépassé'))).toBe(false);
  });

  it('reconnaît une donnée déjà enregistrée', () => {
    expect([409, 400, 500].map((status) => isConflict(new HttpErrorResponse({ status })))).toEqual([
      true,
      false,
      false,
    ]);
  });
});
