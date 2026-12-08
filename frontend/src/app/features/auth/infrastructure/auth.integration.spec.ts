Warning: truncated output (original token count: 20248)
Total output lines: 1805

import { describe, expect, it } from 'vitest';
import { apiPath, decodeSuccessMessage, parseErrorMessage } from '../../../core/api/api-contract';
import { hasPermissions, parseAuthResult, parseIdentity } from '../domain/auth.contract';
import { parseAlerts, parseRecentOrders } from '../../dashboard/domain/dashboard-operations.contract';
import { parseSearch, sources } from '../../search/domain/search.contract';
import {
  notificationEvent,
  parseMark,
  parseFeed,
  parseNotificationPage,
} from '../../notifications/domain/notification.contract';
import { blankFilters, parseAuditPage, parseAuditSummary } from '../../audit/domain/audit.contract';
import { parseCompany } from '../../settings/domain/company.contract';
import { parseCreatedProforma, parseOptions, proformaInput } from '../../sales/domain/proforma.contract';
import { parseCustomer, parseCustomerPage } from '../../sales/domain/customer.contract';
import { parseProforma, parseProformaPage } from '../../sales/domain/proforma-view.contract';
import { parseLinkedOrder } from '../../sales/domain/proforma-conversion.contract';
import { parseInvoice, parseInvoicePage, verifyInvoiceOrder } from '../../sales/domain/invoice.contract';
import { parseOrderDetail } from '../../sales/domain/order-view.contract';
import { parsePaymentSummary, verifyRecordedPayment } from '../../sales/domain/payment.contract';
import { parseAllocations } from '../../sales/domain/payment-allocation.contract';
import { parseCreditPreview, verifyIssuedCredit } from '../../sales/domain/credit-note.contract';
import {
  parseDelivery,
  parseDeliveryPage,
  parseDeliveryProgress,
} from '../../sales/domain/delivery.contract';
import { parsePeriod } from '../../dashboard/domain/dashboard-period.contract';
import {
  parseId,
  parsePage,
  parseTransfer,
  parseTransferDetail,
  parseCount,
  parseCountDetail,
} from '../../inventory/domain/workflow.contract';
import {
  parseMovements,
  parseStock,
  parseBalance,
  parseStockPage,
  parseStockSummary,
} from '../../inventory/domain/stock.contract';
import { parseOverview } from '../../dashboard/domain/dashboard.contract';
import { parseReport, reports } from '../../dashboard/domain/dashboard-reports.contract';
import {
  parseProduct,
  parseProductPage,
  parsePrices,
  parseReferences,
} from '../../products/domain/product.contract';
import { parseUsers, accessInput } from '../../users/domain/users.contract';
import { parseStore, parseStores } from '../../stores/domain/store.contract';
import {
  category as parseExpenseCategory,
  parseExpensePage,
  parseExpenseSummary,
  parseOpenCashSessions,
  verifyCreatedExpense,
  verifyExpenseAction,
} from '../../expenses/domain/expense.contract';
import {
  cents as cashCents,
  parseCandidates,
  parseMovementPage,
  parseSessionPage,
  parseSummary,
  verifyCashCommand,
} from '../../treasury/domain/treasury.contract';
import { parseSupplierPurchases } from '../../procurement/domain/supplier-purchases.contract';
import { parseSupplier, parseSupplierPage } from '../../procurement/domain/supplier.contract';
import { parseGoodsReceipt, parseReceiptPage } from '../../procurement/domain/goods-receipt.contract';
import { parseReturnOptions } from '../../procurement/domain/return-creation.contract';
import {
  parseSupplierReturn,
  parseSupplierReturnPage,
} from '../../procurement/domain/supplier-return.contract';
import {
  parsePurchaseOrder,
  parsePurchaseOrderPage,
  parsePurchaseProgress,
  purchaseOrderInput,
} from '../../procurement/domain/purchase-order.contract';

// Ce test Vitest s’exécute exclusivement dans Node.js.
declare const process: { readonly env: { readonly DSOLAR_AUTH_INTEGRATION?: string } };

const base = 'http://127.0.0.1:3100';
const email = 'auth-ci@example.test';
const password = 'Dsolar-CI-local-only-2026';

async function request(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT' = 'GET',
  body?: object,
  token?: string,
) {
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const response = await fetch(base + apiPath(path), {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  const data: unknown = await response.json();
  return {
    status: response.status,
    data,
    message: decodeSuccessMessage(response.headers.get('X-Success-Message')),
  };
}

function reportPath(path: string): string {
  if (path === 'monthly-revenue') return '/dashboard/monthly-revenue?year=2026';
  if (path === 'top-products' || path === 'recent-activity') return '/dashboard/' + path + '?limit=10';
  return '/dashboard/' + path;
}

async function requestCsv(name: string, token: string) {
  return fetch(base + apiPath('/dashboard/exports/' + name), {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
}

describe.skipIf(process.env.DSOLAR_AUTH_INTEGRATION !== '1')('Contrat HTTP NestJS réel', () => {
  it('connecte, vérifie l’identité, renouvelle puis révoque une session en base', async () => {
    const unauthorized = await request('/auth/me');
    expect(unauthorized.status).toBe(401);

    const invalid = await request('/auth/login', 'POST', { email, password: 'incorrect' });
    expect(invalid.status).toBe(401);
    expect(parseErrorMessage(invalid.data, invalid.status)).toBe('Identifiants ou session invalides.');

    const login = await request('/auth/login', 'POST', { email, password });
    expect(login.status).toBe(201);
    expect(login.message).toBe('Connexion réussie.');
    const session = parseAuthResult(login.data);
    expect(hasPermissions(session.utilisateur, ['users.manage', 'sales.read'])).toBe(true);

    const me = await request('/auth/me', 'GET', undefined, session.jetonAcces);
    expect(me.status).toBe(200);
    expect(parseIdentity(me.data)).toEqual(session.utilisateur);

    const refresh = await request('/auth/refresh', 'POST', { refreshToken: session.jetonRenouvellement });
    expect(refresh.status).toBe(201);
    const next = parseAuthResult(refresh.data);
    expect(next.utilisateur.id).toBe(session.utilisateur.id);
    expect(next.jetonRenouvellement).not.toBe(session.jetonRenouvellement);

    const logout = await request('/auth/logout', 'POST', { refreshToken: next.jetonRenouvellement });
    expect(logout.status).toBe(201);
    expect(logout.message).toBe('Déconnexion effectuée.');
    expect((await request('/auth/me', 'GET', undefined, next.jetonAcces)).status).toBe(401);
  }, 30000);

  it('valide tous les contrats de rapports et les exports CSV réels', async () => {
    const login = await request('/auth/login', 'POST', { email, password });
    expect(login.status).toBe(201);
    const session = parseAuthResult(login.data);
    try {
      const overview = await request('/dashboard/overview', 'GET', undefined, session.jetonAcces);
      expect(overview.status).toBe(200);
      expect(() => parseOverview(overview.data)).not.toThrow();
      const period = await request('/dashboard/period?month=2028-02', 'GET', undefined, session.jetonAcces);
      expect(period.status).toBe(200);
      expect(parsePeriod(period.data, '2028-02').days).toHaveLength(29);
      expect(
        (await request('/dashboard/period?month=2028-13', 'GET', undefined, session.jetonAcces)).status,
      ).toBe(400);
      expect((await request('/dashboard/period?month=2028-02')).status).toBe(401);

      for (const definition of reports) {
        const response = await request(reportPath(definition.path), 'GET', undefined, session.jetonAcces);
        expect(response.status, definition.path).toBe(200);
        const report = parseReport(response.data, definition, 2026);
        if (definition.path === 'monthly-revenue') expect(report.rows).toHaveLength(12);

        if (definition.exportName) {
          const csv = await requestCsv(definition.exportName, session.jetonAcces);
          expect(csv.status).toBe(200);
          expect(csv.headers.get('Content-Type')).toContain('text/csv');
          expect(csv.headers.get('Content-Disposition')).toContain(definition.exportName);
          expect((await csv.text()).trim()).not.toBe('');
        }
      }
    } finally {
      await request('/auth/logout', 'POST', { refreshToken: session.jetonRenouvellement });
    }
  }, 60000);

  it('refuse les routes administratives au magasinier authentifié', async () => {
    const admin = parseAuthResult((await request('/auth/login', 'POST', { email, password })).data);
    const account = {
      email: 'magasinier-ci@example.test',
      fullName: 'Magasinier CI',
      password,
      roleCodes: ['MAGASINIER'],
      storeIds: [],
    };
    const created = await request('/users', 'POST', account, admin.jetonAcces);
    expect(created.status).toBe(201);
    expect(hasPermissions(parseIdentity(created.data), ['inventory.read', 'inventory.manage'])).toBe(true);
    const listed = await request('/users', 'GET', undefined, admin.jetonAcces);
    expect(listed.status).toBe(200);
    expect(parseUsers(listed.data)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ email: account.email, role: 'MAGASINIER', status: 'ACTIVE' }),
      ]),
    );
    expect(JSON.stringify(listed.data)).not.toContain('passwordHash');
    expect(JSON.stringify(listed.data)).not.toContain('tokenVersion');
    const adminPath = '/users/' + admin.utilisateur.id;
    expect(
      (await request(adminPath + '/access', 'PATCH', accessInput('MAGASINIER', []), admin.jetonAcces)).status,
    ).toBe(403);
    const login = await request('/auth/login', 'POST', { email: account.email, password });
    expect(login.status).toBe(201);
    const keeper = parseAuthResult(login.data);
    expect(hasPermissions(keeper.utilisateur, ['users.manage'])).toBe(false);
    expect((await request('/auth/me', 'GET', undefined, keeper.jetonAcces)).status).toBe(200);
    expect((await request('/users', 'GET', undefined, keeper.jetonAcces)).status).toBe(403);
    for (const path of ['/audit', '/audit/summary', '/settings/company']) {
      expect((await request(path)).status, path).toBe(401);
      expect((await request(path, 'GET', undefined, keeper.jetonAcces)).status, path).toBe(403);
    }
    expect((await request('/settings/company', 'PUT', {}, keeper.jetonAcces)).status).toBe(403);
    expect((await request('/accounting/workspace', 'GET', undefined, keeper.jetonAcces)).status).toBe(403);
    expect((await request('/suppliers/search')).status).toBe(401);
    const supplierResponse = await request(
      '/suppliers',
      'POST',
      { name: 'Fournisseur contrat CI', email: 'supplier@example.test', address: 'Dakar CI' },
      keeper.jetonAcces,
    );
    expect(supplierResponse.status).toBe(201);
    const supplier = parseSupplier(supplierResponse.data);
    const supplierPath = '/suppliers/' + supplier.id;
    const purchases = await request(supplierPath + '/purchases-summary', 'GET', undefined, admin.jetonAcces);
    expect(purchases.status).toBe(200);
    expect(parseSupplierPurchases(purchases.data, supplier.id).netReceivedValue).toBe('0.00');
    expect(
      (await request(supplierPath + '/purchases-summary', 'GET', undefined, keeper.jetonAcces)).status,
    ).toBe(403);
    expect((await request(supplierPath + '/purchases-summary')).status).toBe(401);
    const command = { name: 'Fournisseur idempotent CI', operationKey: crypto.randomUUID() };
    const duplicates = await Promise.all([
      request('/suppliers', 'POST', command, keeper.jetonAcces),
      request('/suppliers', 'POST', command, keeper.jetonAcces),
    ]);
    for (const response of duplicates) expect(response.status).toBe(201);
    expect(parseSupplier(duplicates[0]?.data).id).toBe(parseSupplier(duplicates[1]?.data).id);
    expect(
      (await request('/suppliers', 'POST', { ...command, name: 'Autre fournisseur' }, keeper.jetonAcces))
        .status,
    ).toBe(409);
    expect(parseSupplier((await request(supplierPath, 'GET', undefined, admin.jetonAcces)).data)).toEqual(
      supplier,
    );
    const searched = await request(
      '/suppliers/search?search=Dakar%20CI&active=true&page=1&limit=1',
      'GET',
      undefined,
      keeper.jetonAcces,
    );
    expect(searched.status).toBe(200);
    expect(parseSupplierPage(searched.data).items).toContainEqual(supplier);
    expect((await request('/suppliers/search?limit=101', 'GET', undefined, keeper.jetonAcces)).status).toBe(
      400,
    );
    expect((await request(supplierPath, 'PATCH', { name: null }, keeper.jetonAcces)).status).toBe(400);
    const cleared = await request(supplierPath, 'PATCH', { email: null }, keeper.jetonAcces);
    expect(cleared.status).toBe(200);
    expect(parseSupplier(cleared.data).email).toBeNull();
    expect(
      parseSupplier((await request(supplierPath, 'GET', undefined, admin.jetonAcces)).data).email,
    ).toBeNull();
    for (const action of ['deactivate', 'activate'] as const) {
      const changed = await request(supplierPath + '/' + action, 'POST', {}, keeper.jetonAcces);
      expect(changed.status).toBe(201);
      expect(parseSupplier(changed.data).active).toBe(action === 'activate');
      const repeated = await request(supplierPath + '/' + action, 'POST', {}, keeper.jetonAcces);
      expect(repeated.status).toBe(201);
      expect(parseSupplier(repeated.data)).toEqual(parseSupplier(changed.data));
    }
    expect((await request(supplierPath + '/deactivate', 'POST', {})).status).toBe(401);
    expect(
      (
        await request(
          '/users/' + keeper.utilisateur.id + '/access',
          'PATCH',
          accessInput('ADMIN', []),
          keeper.jetonAcces,
        )
      ).status,
    ).toBe(403);
    for (const definition of reports) {
      const response = await request(reportPath(definition.path), 'GET', undefined, keeper.jetonAcces);
      expect(response.status, definition.path).toBe(403);
      if (definition.exportName) {
        const csv = await requestCsv(definition.exportName, keeper.jetonAcces);
        expect(csv.status).toBe(403);
        await csv.text();
      }
    }
    const storeResponse = await request(
      '/stores',
      'POST',
      { code: 'MAG-CI', name: 'Magasin CI', address: 'Dakar' },
      admin.jetonAcces,
    );
    expect(storeResponse.status).toBe(201);
    const store = parseStore(storeResponse.data);
    expect(store.status).toBe('ACTIVE');
    const path = '/stores/' + store.id;
    const notifications = await request('/notifications', 'GET', undefined, admin.jetonAcces);
    expect(notifications.status).toBe(200);
    const feed = parseFeed(notifications.data);
    const notification = feed.items.find((item) => !item.read);
    if (notification) {
      const mark = await request('/notifications/' + notification.id + '/read', 'POST', {}, admin.jetonAcces);
      expect(mark.status).toBe(201);
      expect(() => parseMark(mark.data)).not.toThrow();
    }
    for (const source of sources) {
      const response = await request(
        source.path + '?search=Magasin&page=1&limit=5',
        'GET',
        undefined,
        admin.jetonAcces,
      );
      expect(response.status, source.path).toBe(200);
      expect(() => parseSearch(response.data, source)).not.toThrow();
      if (source.permission === 'sales.read') {
        expect(
          (await request(source.path + '?page=1&limit=5', 'GET', undefined, keeper.jetonAcces)).status,
        ).toBe(403);
      }
    }
    const scoped = await request(
      '/search/stores?search=Magasin&page=1&limit=5',
      'GET',
      undefined,
      keeper.jetonAcces,
    );
    expect(scoped.status).toBe(200);
    const storeSource = sources.find((source) => source.label === 'Magasins');
    if (!storeSource) throw new Error('Source manquante.');
    expect(parseSearch(scoped.data, storeSource).items).toEqual([]);
    const stream = await fetch(base + apiPath('/notifications/stream'), {
      headers: { Authorization: 'Bearer ' + admin.jetonAcces, Accept: 'text/event-stream' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    expect(stream.status).toBe(200);
    expect(stream.headers.get('Content-Type')).toContain('text/event-stream');
    if (!stream.body) throw new Error('Flux SSE absent.');
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      let received = false;
      while (!received) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        if (buffer.length > 512000) throw new Error('Flux SSE trop volumineux.');
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          const event = notificationEvent(block);
          if (event) received = true;
        }
      }
      expect(received).toBe(true);
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    const alerts = await request(
      '/inventory' + path + '/alerts?page=1&limit=5',
      'GET',
      undefined,
      admin.jetonAcces,
    );
    expect(alerts.status).toBe(200);
    expect(parseAlerts(alerts.data, store.id, store.name).items).toEqual([]);
    expect(
      (await request('/inventory' + path + '/alerts?page=1&limit=5', 'GET', undefined, keeper.jetonAcces))
        .status,
    ).toBe(403);
    const recent = await request('/sales-orders/search?page=1&limit=5', 'GET', undefined, admin.jetonAcces);
    expect(recent.status).toBe(200);
    expect(() => parseRecentOrders(recent.data)).not.toThrow();
    expect(
      (await request('/sales-orders/search?page=1&limit=5', 'GET', undefined, keeper.jetonAcces)).status,
    ).toBe(403);
    expect(parseStores((await request('/stores', 'GET', undefined, admin.jetonAcces)).data)).toContainEqual(
      store,
    );
    expect(parseStore((await request(path, 'GET', undefined, admin.jetonAcces)).data)).toEqual(store);
    expect(parseStores((await request('/stores', 'GET', undefined, keeper.jetonAcces)).data)).toEqual([]);
    expect((await request(path, 'GET', undefined, keeper.jetonAcces)).status).toBe(403);
    expect((await request(path, 'PATCH', { name: 'Interdit' }, keeper.jetonAcces)).status).toBe(403);

    const updated = await request(
      path,
      'PATCH',
      { name: 'Magasin CI modifié', address: null },
      admin.jetonAcces,
    );
    expect(updated.status).toBe(200);
    expect(parseStore(updated.data).address).toBeNull();
    const grant = await request(
      '/users/' + keeper.utilisateur.id + '/access',
      'PATCH',
      { roleCodes: ['MAGASINIER'], storeIds: [store.id] },
      admin.jetonAcces,
    );
    expect(grant.status).toBe(200);
    expect(parseIdentity(grant.data).magasinsAutorises).toContain(store.id);
    expect((await request('/stores', 'GET', undefined, keeper.jetonAcces)).status).toBe(401);

    const fresh = parseAuthResult(
      (await request('/auth/login', 'POST', { email: account.email, password })).data,
    );
    expect(
      parseStores((await request('/stores/mine', 'GET', undefined, fresh.jetonAcces)).data),
    ).toHaveLength(1);
    expect((await request(path, 'GET', undefined, fresh.jetonAcces)).status).toBe(200);
    const revoked = await request(
      '/users/' + keeper.utilisateur.id + '/access',
      'PATCH',
      { roleCodes: ['MAGASINIER'], storeIds: [] },
      admin.jetonAcces,
    );
    expect(revoked.status).toBe(200);
    expect(parseIdentity(revoked.data).magasinsAutorises).not.toContain(store.id);
    expect((await request('/stores', 'GET', undefined, fresh.jetonAcces)).status).toBe(401);

    const inactive = await request(path + '/deactivate', 'PATCH', {}, admin.jetonAcces);
    expect(inactive.status).toBe(200);
    expect(parseStore(inactive.d…10248 tokens truncated…PDF-1.4');
      expect((await fetch(base + pdfPath)).status).toBe(401);
      const wrongOrder = await fetch(base + apiPath(salesOrderPath + '/deliveries/' + note.id + '/pdf'), {
        headers: { Authorization: 'Bearer ' + token },
      });
      expect(wrongOrder.status).toBe(404);
      const invoiceResponse = await request('/invoices/from-order/' + deliveryOrderId, 'POST', {}, token);
      expect(invoiceResponse.status).toBe(201);
      const orderDetail = await request(deliveryPath, 'GET', undefined, token);
      expect(orderDetail.status).toBe(200);
      const invoice = verifyInvoiceOrder(
        parseInvoice(invoiceResponse.data),
        parseOrderDetail(orderDetail.data, deliveryOrderId),
      );
      expect(invoice.totalTtc).toBe('2360');
      expect((await request('/invoices/from-order/' + deliveryOrderId, 'POST', {}, token)).status).toBe(409);
      const issuedInvoice = await request('/invoices/' + invoice.id + '/issue', 'POST', {}, token);
      expect(issuedInvoice.status).toBe(201);
      expect(parseInvoice(issuedInvoice.data).status).toBe('ISSUED');
      expect((await request('/invoices/' + invoice.id + '/cancel', 'POST', {}, token)).status).toBe(409);
      const invoiceList = await request(
        '/invoices/search?orderId=' + deliveryOrderId + '&page=1&limit=10',
        'GET',
        undefined,
        token,
      );
      expect(invoiceList.status).toBe(200);
      expect(parseInvoicePage(invoiceList.data).items.map((item) => item.id)).toEqual([invoice.id]);
      const paymentPath = deliveryPath + '/payments';
      const initialPaymentSummary = parsePaymentSummary(
        (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(initialPaymentSummary.remaining).toBe('2360.00');
      const firstPaymentInput = {
        amount: '1000.25',
        method: 'CASH' as const,
        idempotencyKey: crypto.randomUUID(),
      };
      const firstPayment = await request(paymentPath, 'POST', firstPaymentInput, token);
      expect(firstPayment.status).toBe(201);
      const firstPaymentId = verifyRecordedPayment(firstPayment.data, deliveryOrderId, firstPaymentInput);
      const firstReplay = await request(paymentPath, 'POST', firstPaymentInput, token);
      expect(firstReplay.status).toBe(201);
      expect(verifyRecordedPayment(firstReplay.data, deliveryOrderId, firstPaymentInput)).toBe(
        firstPaymentId,
      );
      const partialPaymentSummary = parsePaymentSummary(
        (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(partialPaymentSummary.remaining).toBe('1359.75');
      expect(partialPaymentSummary.nextPaymentMustSettle).toBe(true);
      const secondPaymentInput = {
        amount: '1359.75',
        method: 'MOBILE_MONEY' as const,
        idempotencyKey: crypto.randomUUID(),
        externalReference: 'CI-REGLEMENT-2',
      };
      expect(
        (await request(paymentPath, 'POST', { ...secondPaymentInput, amount: '1359.74' }, token)).status,
      ).toBe(409);
      const secondPayment = await request(paymentPath, 'POST', secondPaymentInput, token);
      expect(secondPayment.status).toBe(201);
      const secondPaymentId = verifyRecordedPayment(secondPayment.data, deliveryOrderId, secondPaymentInput);
      const paid = parsePaymentSummary(
        (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(paid.remaining).toBe('0.00');
      expect(paid.activeInstallments).toBe(2);
      expect(paid.canRecord).toBe(false);
      expect(
        (
          await request(
            paymentPath,
            'POST',
            { ...firstPaymentInput, idempotencyKey: crypto.randomUUID() },
            token,
          )
        ).status,
      ).toBe(409);
      const allocationPath = paymentPath + '/' + secondPaymentId + '/allocations';
      const beforeAllocation = await request(paymentPath + '/allocations', 'GET', undefined, token);
      expect(beforeAllocation.status).toBe(200);
      expect(parseAllocations(beforeAllocation.data, deliveryOrderId).invoices[0]?.remaining).toBe('2360.00');
      expect(
        (await request(allocationPath, 'POST', { invoiceId: invoice.id, amount: '1359.76' }, token)).status,
      ).toBe(409);
      const allocated = await request(
        allocationPath,
        'POST',
        { invoiceId: invoice.id, amount: '1359.75' },
        token,
      );
      expect(allocated.status).toBe(201);
      const allocatedSnapshot = parseAllocations(
        (await request(paymentPath + '/allocations', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(allocatedSnapshot.invoices[0]?.remaining).toBe('1000.25');
      expect(allocatedSnapshot.payments.find((item) => item.id === secondPaymentId)?.available).toBe('0.00');
      const reason = { reason: 'Contrepassation de contrôle CI' };
      expect(
        (await request(paymentPath + '/' + secondPaymentId + '/reverse', 'POST', reason, token)).status,
      ).toBe(409);
      expect(
        (await request(allocationPath + '/' + parseId(allocated.data) + '/cancel', 'POST', reason, token))
          .status,
      ).toBe(201);
      expect(
        parseAllocations(
          (await request(paymentPath + '/allocations', 'GET', undefined, token)).data,
          deliveryOrderId,
        ).invoices[0]?.remaining,
      ).toBe('2360.00');
      expect(
        (await request(paymentPath + '/' + firstPaymentId + '/reverse', 'POST', reason, token)).status,
      ).toBe(409);
      expect(
        (await request(paymentPath + '/' + secondPaymentId + '/reverse', 'POST', reason, token)).status,
      ).toBe(201);
      expect(
        (await request(paymentPath + '/' + secondPaymentId + '/reverse', 'POST', reason, token)).status,
      ).toBe(409);
      const reversed = parsePaymentSummary(
        (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(reversed.remaining).toBe('1359.75');
      expect(reversed.activeInstallments).toBe(1);
      expect(reversed.payments.find((item) => item.id === secondPaymentId)?.status).toBe('REVERSED');
      expect(
        (await request(paymentPath + '/' + firstPaymentId + '/reverse', 'POST', reason, token)).status,
      ).toBe(201);
      expect(
        parsePaymentSummary(
          (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
          deliveryOrderId,
        ).remaining,
      ).toBe('2360.00');
      const creditLine = invoice.lines[0];
      if (!creditLine) throw new Error('Ligne de facture absente.');
      const creditLines = [{ invoiceLineId: creditLine.id, netAmount: '50.00' }];
      const creditPath = '/invoices/' + invoice.id + '/credit-notes';
      const creditPreview = await request(creditPath + '/preview', 'POST', { lines: creditLines }, token);
      expect(creditPreview.status).toBe(201);
      const calculatedCredit = parseCreditPreview(creditPreview.data, invoice.id, creditLines);
      expect(calculatedCredit.amount).toBe('59.00');
      const creditCommand = {
        operationKey: crypto.randomUUID(),
        amount: calculatedCredit.amount,
        reason: 'Correction de prix CI',
        lines: creditLines,
      };
      const creditIssued = await request(creditPath, 'POST', creditCommand, token);
      expect(creditIssued.status).toBe(201);
      const creditNote = verifyIssuedCredit(creditIssued.data, invoice.id, creditCommand);
      const creditReplay = await request(creditPath, 'POST', creditCommand, token);
      expect(creditReplay.status).toBe(201);
      expect(verifyIssuedCredit(creditReplay.data, invoice.id, creditCommand).id).toBe(creditNote.id);
      expect(
        (await request(creditPath, 'POST', { ...creditCommand, reason: 'Autre correction de prix' }, token))
          .status,
      ).toBe(409);
      expect(
        parsePaymentSummary(
          (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
          deliveryOrderId,
        ).remaining,
      ).toBe('2301.00');
      expect(
        (await request('/customers/search?proformaId=' + draft.id, 'GET', undefined, token)).status,
      ).toBe(400);
      const expenseCategoryResponse = await request(
        '/expenses/categories',
        'POST',
        { name: 'Transport contrat CI' },
        token,
      );
      expect(expenseCategoryResponse.status).toBe(201);
      const expenseCategory = parseExpenseCategory(expenseCategoryResponse.data);
      const expenseRegisterResponse = await request(
        '/treasury/registers',
        'POST',
        { storeId: store.id, name: 'Caisse contrat dépenses CI' },
        token,
      );
      expect(expenseRegisterResponse.status).toBe(201);
      const expenseOpenResponse = await request(
        '/treasury/registers/' + parseId(expenseRegisterResponse.data) + '/open',
        'POST',
        { amount: '100.00' },
        token,
      );
      expect(expenseOpenResponse.status).toBe(201);
      const expenseSessionId = parseId(expenseOpenResponse.data);
      const expenseSessions = await request('/treasury/registers', 'GET', undefined, token);
      expect(expenseSessions.status).toBe(200);
      expect(parseOpenCashSessions(expenseSessions.data)).toContainEqual({
        id: expenseSessionId,
        storeId: store.id,
        name: 'Caisse contrat dépenses CI',
      });
      const expenseInput = {
        storeId: store.id,
        categoryId: expenseCategory.id,
        description: 'Transport contrat CI',
        amount: '70.25',
        operationKey: crypto.randomUUID(),
      };
      const expenseCreated = await request('/expenses', 'POST', expenseInput, token);
      expect(expenseCreated.status).toBe(201);
      const expense = verifyCreatedExpense(expenseCreated.data, expenseInput);
      expect(
        verifyCreatedExpense((await request('/expenses', 'POST', expenseInput, token)).data, expenseInput).id,
      ).toBe(expense.id);
      const expensePath = '/expenses/' + expense.id;
      expect(
        (await request(expensePath + '/pay', 'POST', { method: 'CASH', sessionId: expenseSessionId }, token))
          .status,
      ).toBe(409);
      const expenseApproved = await request(expensePath + '/approve', 'POST', {}, token);
      expect(expenseApproved.status).toBe(201);
      const approvedExpense = verifyExpenseAction(expenseApproved.data, expense, 'approve');
      const expensePaid = await request(
        expensePath + '/pay',
        'POST',
        { method: 'CASH', sessionId: expenseSessionId },
        token,
      );
      expect(expensePaid.status).toBe(201);
      const paidExpense = verifyExpenseAction(expensePaid.data, approvedExpense, 'pay');
      expect(
        (await request(expensePath + '/pay', 'POST', { method: 'CASH', sessionId: expenseSessionId }, token))
          .status,
      ).toBe(409);
      const expenseRefunded = await request(
        expensePath + '/refund',
        'POST',
        { reason: 'Remboursement contrat CI' },
        token,
      );
      expect(expenseRefunded.status).toBe(201);
      expect(verifyExpenseAction(expenseRefunded.data, paidExpense, 'refund').status).toBe('REFUNDED');
      const expenseSearch = await request(
        '/expenses/search?status=REFUNDED&search=Transport%20contrat%20CI&page=1&limit=1',
        'GET',
        undefined,
        token,
      );
      expect(expenseSearch.status).toBe(200);
      expect(parseExpensePage(expenseSearch.data).items.map((item) => item.id)).toContain(expense.id);
      const expenseSummary = await request('/expenses/summary?storeId=' + store.id, 'GET', undefined, token);
      expect(expenseSummary.status).toBe(200);
      expect(parseExpenseSummary(expenseSummary.data)).toContainEqual({
        status: 'REFUNDED',
        categoryId: expenseCategory.id,
        count: 1,
        amount: '70.25',
      });
      expect((await request('/expenses/search')).status).toBe(401);
      expect((await request('/expenses/search?limit=101', 'GET', undefined, token)).status).toBe(400);
      const sourcePath = '/treasury/sessions/' + expenseSessionId;
      const initialCash = await request(sourcePath + '/summary', 'GET', undefined, token);
      expect(initialCash.status).toBe(200);
      expect(cashCents(parseSummary(initialCash.data, expenseSessionId).expected)).toBe(10000n);
      const expenseMovements = await request(
        sourcePath + '/movements?page=1&limit=1',
        'GET',
        undefined,
        token,
      );
      expect(expenseMovements.status).toBe(200);
      const cashPage = parseMovementPage(expenseMovements.data, expenseSessionId);
      expect(cashPage.total).toBe(2);
      expect(cashPage.items[0]?.reversible).toBe(false);
      const registerSessions = await request(
        '/treasury/registers/' + parseId(expenseRegisterResponse.data) + '/sessions?page=1&limit=1',
        'GET',
        undefined,
        token,
      );
      expect(registerSessions.status).toBe(200);
      expect(
        parseSessionPage(registerSessions.data, parseId(expenseRegisterResponse.data)).items[0]?.id,
      ).toBe(expenseSessionId);
      const targetRegister = await request(
        '/treasury/registers',
        'POST',
        { storeId: store.id, name: 'Caisse transfert CI' },
        token,
      );
      expect(targetRegister.status).toBe(201);
      const targetOpen = await request(
        '/treasury/registers/' + parseId(targetRegister.data) + '/open',
        'POST',
        { amount: '0' },
        token,
      );
      expect(targetOpen.status).toBe(201);
      const targetId = parseId(targetOpen.data);
      const transferInput = { destinationId: targetId, amount: '40.25', operationKey: crypto.randomUUID() };
      const transferCommand = { ...transferInput, kind: 'transfer' as const, sessionId: expenseSessionId };
      const transferred = await request(sourcePath + '/transfer', 'POST', transferInput, token);
      expect(transferred.status).toBe(201);
      const debit = verifyCashCommand(transferred.data, transferCommand);
      const transferReplay = await request(sourcePath + '/transfer', 'POST', transferInput, token);
      expect(transferReplay.status).toBe(201);
      expect(verifyCashCommand(transferReplay.data, transferCommand).id).toBe(debit.id);
      expect(
        cashCents(
          parseSummary(
            (await request(sourcePath + '/summary', 'GET', undefined, token)).data,
            expenseSessionId,
          ).expected,
        ),
      ).toBe(5975n);
      const targetPath = '/treasury/sessions/' + targetId;
      expect(
        cashCents(
          parseSummary((await request(targetPath + '/summary', 'GET', undefined, token)).data, targetId)
            .expected,
        ),
      ).toBe(4025n);
      const manualInput = {
        amount: '10.50',
        reason: 'Entrée manuelle CI',
        operationKey: crypto.randomUUID(),
      };
      const manual = await request(targetPath + '/movements', 'POST', manualInput, token);
      expect(manual.status).toBe(201);
      const movement = verifyCashCommand(manual.data, { ...manualInput, kind: 'move', sessionId: targetId });
      const reversalInput = { reason: 'Correction manuelle CI', operationKey: crypto.randomUUID() };
      const reversal = await request(
        '/treasury/movements/' + movement.id + '/reverse',
        'POST',
        reversalInput,
        token,
      );
      expect(reversal.status).toBe(201);
      verifyCashCommand(reversal.data, {
        ...reversalInput,
        kind: 'reverse',
        sessionId: targetId,
        movementId: movement.id,
        amount: '-10.50',
      });
      const candidates = await request(
        sourcePath + '/reconciliation-candidates?page=1&limit=10',
        'GET',
        undefined,
        token,
      );
      expect(candidates.status).toBe(200);
      expect(parseCandidates(candidates.data).items.some((item) => item.id === firstPaymentId)).toBe(false);
      const closedCashSession = await request(targetPath + '/close', 'POST', { amount: '40.00' }, token);
      expect(closedCashSession.status).toBe(201);
      const closedSummary = parseSummary(
        (await request(targetPath + '/summary', 'GET', undefined, token)).data,
        targetId,
      );
      expect(closedSummary.closedAt).not.toBeNull();
      expect(cashCents(closedSummary.difference ?? '0')).toBe(-25n);
      expect(
        (
          await request(
            targetPath + '/movements',
            'POST',
            { ...manualInput, operationKey: crypto.randomUUID() },
            token,
          )
        ).status,
      ).toBe(409);
      expect((await request(sourcePath + '/movements')).status).toBe(401);
      const orders = await request('/sales-orders/search?page=1&limit=5', 'GET', undefined, token);
      expect(orders.status).toBe(200);
      expect(parseRecentOrders(orders.data)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ total: '2\u202f360,00 FCFA', paymentStatus: 'Impayée' }),
        ]),
      );
      const transferPaymentInput = {
        amount: '100.25',
        method: 'BANK_TRANSFER' as const,
        idempotencyKey: crypto.randomUUID(),
        externalReference: 'CI-1',
      };
      const transferPayment = await request(paymentPath, 'POST', transferPaymentInput, token);
      expect(transferPayment.status).toBe(201);
      const transferPaymentId = verifyRecordedPayment(
        transferPayment.data,
        deliveryOrderId,
        transferPaymentInput,
      );
      const transferPaymentSummary = parsePaymentSummary(
        (await request(paymentPath + '/summary', 'GET', undefined, token)).data,
        deliveryOrderId,
      );
      expect(transferPaymentSummary.payments).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: transferPaymentId, method: 'BANK_TRANSFER' })]),
      );
      const currentCompany = await request('/settings/company', 'GET', undefined, token);
      expect(currentCompany.status).toBe(200);
      const previousCompany = parseCompany(currentCompany.data);
      const companyInput = {
        ...previousCompany.input,
        legalName: 'DSolar contrat CI',
        expectedRevision: previousCompany.revision,
      };
      const updatedCompany = await request('/settings/company', 'PUT', companyInput, token);
      expect(updatedCompany.status).toBe(200);
      expect(parseCompany(updatedCompany.data).revision).toBe(previousCompany.revision + 1);
      expect((await request('/settings/company', 'PUT', companyInput, token)).status).toBe(409);
      const reloadedCompany = await request('/settings/company', 'GET', undefined, token);
      expect(parseCompany(reloadedCompany.data)).toEqual(parseCompany(updatedCompany.data));

      const auditFilters = { ...blankFilters(), action: 'COMPANY_SETTINGS_UPDATED' };
      const audit = await request('/audit?action=COMPANY_SETTINGS_UPDATED&limit=30', 'GET', undefined, token);
      expect(audit.status).toBe(200);
      expect(parseAuditPage(audit.data, auditFilters, 30).items.length).toBeGreaterThan(0);
      expect(JSON.stringify(audit.data)).not.toContain('"payload"');
      const auditSummary = await request(
        '/audit/summary?action=COMPANY_SETTINGS_UPDATED',
        'GET',
        undefined,
        token,
      );
      expect(auditSummary.status).toBe(200);
      expect(parseAuditSummary(auditSummary.data).total).toBeGreaterThan(0);
      const notificationPage = await request(
        '/notifications?page=1&limit=30&read=false',
        'GET',
        undefined,
        token,
      );
      expect(notificationPage.status).toBe(200);
      expect(() => parseNotificationPage(notificationPage.data, 1, 30, 'false')).not.toThrow();
    } finally {
      await request('/auth/logout', 'POST', { refreshToken: saleAdmin.jetonRenouvellement });
    }
  }, 120000);
});
