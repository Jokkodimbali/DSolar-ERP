import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { duplicateTaxId } from './unique-conflict';

const p2002 = (modelName: string, target: string[]) =>
  new Prisma.PrismaClientKnownRequestError('doublon', {
    code: 'P2002',
    clientVersion: '6',
    meta: { modelName, target },
  });

describe('duplicateTaxId', () => {
  // Forme réellement renvoyée par Prisma pour un index unique sur une expression.
  const target = ['upper(regexp_replace(taxId', "'\\s'::text", "''::text", "'g'::text))"];

  it('explique un NINEA déjà utilisé', () => {
    const error = duplicateTaxId(p2002('Supplier', target));
    expect(error).toBeInstanceOf(ConflictException);
    expect(error?.message).toBe('Un autre fournisseur utilise déjà ce NINEA.');
    expect(duplicateTaxId(p2002('Customer', target))?.message).toBe(
      'Un autre client utilise déjà ce NINEA. S’il n’est pas dans votre liste, demandez à l’administrateur de vous l’attribuer.',
    );
  });

  it('ignore les autres erreurs', () => {
    expect(duplicateTaxId(p2002('IdempotencyKey', ['key']))).toBeNull();
    expect(duplicateTaxId(new Error('autre'))).toBeNull();
  });
});
