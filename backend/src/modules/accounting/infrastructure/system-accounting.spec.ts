import { expenseAccountCode, paymentAccountCode } from './system-accounting';

describe('Référentiel comptable automatique', () => {
  it.each([
    ['Transport et livraison', '618100'],
    ['Électricité et eau', '605900'],
    ['Fournitures de bureau', '605500'],
    ['Maintenance', '624300'],
    ['Nouvelle catégorie métier', '658800'],
  ])('affecte la catégorie « %s » au compte %s', (name, code) => {
    expect(expenseAccountCode(name)).toBe(code);
  });

  it.each([
    ['CASH', '571000', '571000'],
    ['BANK_TRANSFER', '521000', '521000'],
    ['CHEQUE', '511000', '521000'],
    ['MOBILE_MONEY', '552000', '552000'],
    ['OTHER', '471000', '471000'],
  ] as const)(
    'affecte le paiement %s au compte d’encaissement et de décaissement prévu',
    (method, receipt, expense) => {
      expect(paymentAccountCode(method, 'receipt')).toBe(receipt);
      expect(paymentAccountCode(method, 'expense')).toBe(expense);
    },
  );
});
