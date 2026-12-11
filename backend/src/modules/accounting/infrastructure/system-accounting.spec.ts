import { expenseAccountCode, inferredClass, paymentAccountCode } from './system-accounting';

describe('Référentiel comptable automatique', () => {
  it.each([
    ['Transport et livraison', '612000'],
    ['Transport du personnel', '618100'],
    ['Électricité', '605200'],
    ['Eau', '605100'],
    ['Carburant', '605300'],
    ['Internet et téléphone', '628000'],
    ['Fournitures de bureau', '605500'],
    ['Maintenance', '624300'],
    ['Nouvelle catégorie métier', '658800'],
    ['Loyer', '622200'],
    ['Loyer du bureau', '622200'],
    ['Location de magasin', '622200'],
    ['Location de véhicule', '622800'],
    ['Assurance véhicule', '625800'],
    ['Assurance transport', '625800'],
    ['Publicité et marketing', '627800'],
    ['Frais bancaires', '631800'],
    ['Agios', '631800'],
    ['Honoraires du comptable', '632400'],
    ['Notaire', '632400'],
    ['Salaires', '661100'],
    ['Paie du personnel', '661100'],
    ['Patente', '641200'],
    ['Droits de timbre', '646200'],
    ['Impôts et taxes', '648000'],
    ['Amendes et pénalités', '647800'],
    ['Entretien du bureau', '624300'],
    ['Fournitures d’entretien', '605500'],
    ['Matériel de bureau', '605500'],
    ['Taxi', '618100'],
  ])('affecte la catégorie « %s » au compte %s', (name, code) => {
    expect(expenseAccountCode(name)).toBe(code);
  });

  it.each([
    ['CASH', '571000', '571000'],
    ['BANK_TRANSFER', '521000', '521000'],
    ['CHEQUE', '513000', '521000'],
    ['MOBILE_MONEY', '552000', '552000'],
    ['OTHER', '471000', '471000'],
  ] as const)(
    'affecte le paiement %s au compte d’encaissement et de décaissement prévu',
    (method, receipt, expense) => {
      expect(paymentAccountCode(method, 'receipt')).toBe(receipt);
      expect(paymentAccountCode(method, 'expense')).toBe(expense);
    },
  );

  it('laisse le compte 471000 sans classement : son solde choisit le côté du bilan', () => {
    expect(inferredClass('471000', 'Débiteurs et créditeurs divers (attente)')).toBeNull();
  });
});
