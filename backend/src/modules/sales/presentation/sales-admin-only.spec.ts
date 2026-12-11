import 'reflect-metadata';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessGuard } from '../../identity/presentation/access.guard';
import { CreditNotesController } from './credit-notes.controller';
import { InvoicesController } from './invoices.controller';
import { OrdersController } from './orders.controller';
import { PaymentsController } from './payments.controller';

function guardFor(isAdmin: boolean) {
  const user = {
    id: 'u',
    status: 'ACTIVE',
    tokenVersion: 1,
    isAdmin,
    permissions: ['sales.read', 'sales.manage'],
  };
  const session = { userId: 'u', revokedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  return new AccessGuard(
    new Reflector(),
    { verifyAccess: async () => ({ sub: 'u', sid: 's', ver: 1 }) } as never,
    { findAccessById: async () => user } as never,
    { findById: async () => session } as never,
  );
}

function context(controller: { prototype: object; name: string }, method: string): ExecutionContext {
  const handler = (controller.prototype as Record<string, () => unknown>)[method];
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: 'Bearer jeton' } }) }),
  } as unknown as ExecutionContext;
}

describe('Corrections commerciales réservées à l’administrateur', () => {
  const adminOnly = [
    [InvoicesController, 'cancel'],
    [CreditNotesController, 'preview'],
    [CreditNotesController, 'issue'],
    [PaymentsController, 'reverse'],
    [PaymentsController, 'cancelAllocation'],
  ] as const;
  const commercialWork = [
    [InvoicesController, 'createFromOrder'],
    [InvoicesController, 'issue'],
    [PaymentsController, 'record'],
    [PaymentsController, 'allocate'],
    [OrdersController, 'confirm'],
  ] as const;

  it.each(adminOnly)(
    '%p.%s est refusé au commercial et permis à l’administrateur',
    async (controller, method) => {
      await expect(guardFor(false).canActivate(context(controller, method))).rejects.toThrow(
        ForbiddenException,
      );
      await expect(guardFor(true).canActivate(context(controller, method))).resolves.toBe(true);
    },
  );

  it.each(commercialWork)('%p.%s reste ouvert au commercial', async (controller, method) => {
    await expect(guardFor(false).canActivate(context(controller, method))).resolves.toBe(true);
  });
});
