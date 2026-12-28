import { Prisma } from '@prisma/client';
import { conflictMessage } from './unique-conflict';

const failure = (code: string, modelName: string, target: string | string[]) =>
  new Prisma.PrismaClientKnownRequestError('échec', {
    code,
    clientVersion: 'test',
    meta: { modelName, target },
  });

describe('messages des doublons', () => {
  it.each([
    ['CashSession', ['registerId'], 'Une session est déjà ouverte pour cette caisse.'],
    ['CashSession', 'CashSession_one_open', 'Une session est déjà ouverte pour cette caisse.'],
    ['CashRegister', ['storeId', 'name'], 'Une caisse porte déjà ce nom dans ce magasin.'],
    ['ExpenseCategory', ['name'], 'Une catégorie de dépense porte déjà ce nom.'],
    [
      'SupplierCredit',
      ['supplierId', 'reference'],
      'Ce fournisseur a déjà un avoir enregistré avec cette référence.',
    ],
  ])('explique le doublon %s %s', (model, target, message) => {
    expect(conflictMessage(failure('P2002', model, target))).toBe(message);
  });

  it('invite à réessayer lors d’une opération simultanée', () => {
    expect(conflictMessage(failure('P2034', 'CashSession', []))).toBe(
      'Une autre opération est en cours sur ces données. Réessayez.',
    );
  });

  it('signale une opération déjà enregistrée dans les autres cas', () => {
    expect(conflictMessage(failure('P2002', 'CashMovement', ['operationKey']))).toBe(
      'Cette opération est déjà enregistrée.',
    );
  });
});
