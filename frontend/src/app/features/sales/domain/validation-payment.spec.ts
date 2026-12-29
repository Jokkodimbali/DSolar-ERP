import { describe, expect, it } from 'vitest';
import { validationPayment } from './validation-payment';

describe('Encaissement à la validation d’un devis', () => {
  it('encaisse tout sans montant saisi', () => {
    expect(validationPayment('FULL', '236.00', '', 'CASH')).toEqual({ mode: 'FULL', method: 'CASH' });
  });

  it('accepte une première tranche saisie à la française', () => {
    expect(validationPayment('PARTIAL', '10000.00', '2 500,5', 'CASH')).toEqual({
      mode: 'PARTIAL',
      method: 'CASH',
      amount: '2500.5',
    });
  });

  it.each(['', '0', '236', '300', 'abc'])('refuse la tranche « %s »', (amount) => {
    expect(() => validationPayment('PARTIAL', '236.00', amount, 'CASH')).toThrow('inférieur au total');
  });

  it('joint l’échéance du solde seulement si elle est choisie', () => {
    expect(validationPayment('PARTIAL', '100.00', '40', 'CASH', '2027-01-31')).toMatchObject({
      balanceDueAt: '2027-01-31',
    });
    expect(validationPayment('PARTIAL', '100.00', '40', 'CASH')).not.toHaveProperty('balanceDueAt');
    expect(validationPayment('FULL', '100.00', '', 'CASH', '2027-01-31')).not.toHaveProperty('balanceDueAt');
  });
});
