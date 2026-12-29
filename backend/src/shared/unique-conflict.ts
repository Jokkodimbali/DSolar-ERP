import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

const DUPLICATES: Record<string, string> = {
  'CashSession.registerId': 'Une session est déjà ouverte pour cette caisse.',
  'CashSession.CashSession_one_open': 'Une session est déjà ouverte pour cette caisse.',
  'CashRegister.storeId,name': 'Une caisse porte déjà ce nom dans ce magasin.',
  'ExpenseCategory.name': 'Une catégorie de dépense porte déjà ce nom.',
  'SupplierCredit.supplierId,reference': 'Ce fournisseur a déjà un avoir enregistré avec cette référence.',
};

/** Explique en clair un doublon (P2002) ou une écriture simultanée (P2034). */
export function conflictMessage(error: Prisma.PrismaClientKnownRequestError): string {
  if (error.code === 'P2034') return 'Une autre opération est en cours sur ces données. Réessayez.';
  const { modelName, target } = (error.meta ?? {}) as { modelName?: string; target?: string | string[] };
  const fields = Array.isArray(target) ? target.join(',') : (target ?? '');
  return DUPLICATES[(modelName ?? '') + '.' + fields] ?? 'Cette opération est déjà enregistrée.';
}

/** NINEA refusé par l'index unique des fournisseurs ou des clients. */
export function duplicateTaxId(error: unknown): ConflictException | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return null;
  const { modelName, target } = (error.meta ?? {}) as { modelName?: string; target?: string | string[] };
  if (!String(target).includes('taxId')) return null;
  return new ConflictException(
    modelName === 'Customer'
      ? 'Un autre client utilise déjà ce NINEA. S’il n’est pas dans votre liste, demandez à l’administrateur de vous l’attribuer.'
      : 'Un autre fournisseur utilise déjà ce NINEA.',
  );
}
