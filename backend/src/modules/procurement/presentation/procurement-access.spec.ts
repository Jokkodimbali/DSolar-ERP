import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AccessGuard, REQUIRED_PERMISSIONS } from '../../identity/presentation/access.guard';
import { SuppliersController } from './suppliers.controller';
import { ProcurementSearchController } from './procurement-search.controller';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { GoodsReceiptsController } from './goods-receipts.controller';
import { SupplierInvoicesController } from './supplier-invoices.controller';

describe('Procurement endpoint authorization', () => {
  it('protects all invoice archive endpoints with users.manage', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, SupplierInvoicesController)).toContain(AccessGuard);
    expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, SupplierInvoicesController)).toEqual(['users.manage']);
    const prototype = SupplierInvoicesController.prototype as unknown as Record<string, unknown>;
    for (const method of ['list', 'upload', 'download', 'preview']) {
      expect(typeof prototype[method]).toBe('function');
    }
  });

  const policies: Array<{
    controller: { prototype: object; name: string };
    read: string[];
    manage: string[];
  }> = [
    {
      controller: SuppliersController,
      read: ['list', 'get'],
      manage: ['create', 'update', 'activate', 'deactivate'],
    },
    { controller: ProcurementSearchController, read: ['suppliers', 'orders', 'receipts'], manage: [] },
    { controller: PurchaseOrdersController, read: ['list', 'get'], manage: ['create', 'confirm', 'cancel'] },
    { controller: GoodsReceiptsController, read: ['list', 'get'], manage: ['create', 'confirm', 'cancel'] },
  ];

  for (const { controller, read, manage } of policies) {
    it(`${controller.name} uses AccessGuard`, () => {
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(AccessGuard);
    });
    for (const [methods, permission] of [
      // Les achats montrent les prix d’achat : leur consultation exige aussi inventory.manage,
      // que le commercial (inventory.read) n’a pas.
      [read, 'inventory.manage'],
      [manage, 'inventory.manage'],
    ] as const) {
      for (const method of methods) {
        it(`${controller.name}.${method} requires ${permission}`, () => {
          const handler = (controller.prototype as Record<string, () => unknown>)[method];
          expect(typeof handler).toBe('function');
          expect(Reflect.getMetadata(REQUIRED_PERMISSIONS, handler)).toEqual([permission]);
        });
      }
    }
  }
});
