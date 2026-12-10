import '@angular/compiler';
import { Injector, type Type } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { SessionService } from '../auth/application/session.service';
import { ExpenseCategorySettingsComponent } from '../expenses/presentation/expense-category-settings.component';
import { ExpensesApi } from '../expenses/infrastructure/expenses.api';
import { ProductReferenceSettingsComponent } from '../products/presentation/product-reference-settings.component';
import { ProductsApi } from '../products/infrastructure/products.api';
import { StoresApi } from '../stores/infrastructure/stores.api';
import { CashRegisterSettingsComponent } from '../treasury/presentation/cash-register-settings.component';
import { TreasuryApi } from '../treasury/infrastructure/treasury.api';

const session = { provide: SessionService, useValue: { can: () => true } };

function build<T>(component: Type<T>, providers: { provide: unknown; useValue: unknown }[]): T {
  const injector = Injector.create({
    providers: [session, ...providers, { provide: component, useFactory: () => new component(), deps: [] }],
  });
  return injector.get(component);
}

describe('Après un enregistrement dans les paramètres', () => {
  it('ferme la fenêtre de la marque et recharge la liste', () => {
    const api = { references: vi.fn(() => of([])), createReference: vi.fn(() => of([])) };
    const page = build(ProductReferenceSettingsComponent, [{ provide: ProductsApi, useValue: api }]);
    page.openReference('brands');
    page.referenceForm.controls.name.setValue('Deye');
    api.references.mockClear();

    page.saveReference();

    expect(page.referenceKind()).toBeNull();
    expect(api.references).toHaveBeenCalledWith('brands');
    expect(page.busy()).toBe(false);
  });

  it('recharge les catégories de dépense', () => {
    const api = { categories: vi.fn(() => of([])), createCategory: vi.fn(() => of({})) };
    const page = build(ExpenseCategorySettingsComponent, [{ provide: ExpensesApi, useValue: api }]);
    page.create();
    page.name.setValue('Transport');
    api.categories.mockClear();

    page.save();

    expect(api.categories).toHaveBeenCalledTimes(1);
  });

  it('recharge les caisses', () => {
    const api = { registers: vi.fn(() => of([])), create: vi.fn(() => of({})) };
    const stores = {
      list: vi.fn(() => of([{ id: 'a', name: 'Dépôt', status: 'ACTIVE' }])),
    };
    const page = build(CashRegisterSettingsComponent, [
      { provide: TreasuryApi, useValue: api },
      { provide: StoresApi, useValue: stores },
    ]);
    page.openCreate();
    page.form.setValue({ storeId: 'a', name: 'Caisse 1' });
    api.registers.mockClear();

    page.save();

    expect(api.registers).toHaveBeenCalledTimes(1);
  });
});
