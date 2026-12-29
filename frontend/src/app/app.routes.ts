import type { Routes } from '@angular/router';
import {
  authenticatedGuard,
  guestGuard,
  dashboardGuard,
  saleCreationGuard,
  ordersReadGuard,
  stockAlertsGuard,
  usersGuard,
  expensesGuard,
  productsGuard,
  suppliersGuard,
  supplierReturnsGuard,
  settingsGuard,
  storesSettingsGuard,
} from './features/auth/application/auth.guards';
export const routes: Routes = [
  {
    path: 'connexion',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/presentation/login.page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [authenticatedGuard],
    canActivateChild: [authenticatedGuard],
    data: { reuse: true },
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./layout/home.page').then((m) => m.HomePage),
      },
      {
        path: 'tableau-de-bord',
        loadComponent: () =>
          import('./features/dashboard/presentation/dashboard-section').then((m) => m.DashboardSection),
        children: [
          {
            path: 'commercial',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/dashboard/presentation/commercial-dashboard.page').then(
                (m) => m.CommercialDashboardPage,
              ),
          },
          {
            path: '',
            pathMatch: 'full',
            canActivate: [dashboardGuard],
            loadComponent: () =>
              import('./features/dashboard/presentation/dashboard.page').then((m) => m.DashboardPage),
          },
          {
            path: 'activite',
            canActivate: [dashboardGuard],
            loadComponent: () =>
              import('./features/dashboard/presentation/activity.page').then((m) => m.ActivityPage),
          },
        ],
      },
      { path: 'activite', pathMatch: 'full', redirectTo: 'tableau-de-bord/activite' },
      {
        path: 'comptabilite',
        loadComponent: () =>
          import('./features/accounting/ledger/presentation/accounting-section').then(
            (m) => m.AccountingSection,
          ),
        children: [
          {
            path: 'tva',
            canActivate: [usersGuard],
            loadComponent: () =>
              import('./features/accounting/ledger/presentation/monthly-vat.page').then(
                (m) => m.MonthlyVatPage,
              ),
          },
          {
            path: '',
            pathMatch: 'full',
            canActivate: [usersGuard],
            loadComponent: () =>
              import('./features/accounting/ledger/presentation/ledger.page').then((m) => m.LedgerPage),
          },
          {
            path: 'tresorerie',
            canActivate: [expensesGuard],
            loadComponent: () =>
              import('./features/treasury/presentation/treasury.page').then((m) => m.TreasuryPage),
          },
          {
            path: 'depenses',
            canActivate: [expensesGuard],
            loadComponent: () =>
              import('./features/expenses/presentation/expenses.page').then((m) => m.ExpensesPage),
          },
          {
            path: 'parametres',
            pathMatch: 'full',
            redirectTo: '/parametres',
          },
          {
            path: 'banque',
            pathMatch: 'full',
            redirectTo: '/comptabilite',
          },
        ],
      },
      { path: 'banque', pathMatch: 'full', redirectTo: '/comptabilite' },
      {
        path: 'gestion-financiere',
        children: [
          { path: '', pathMatch: 'full', redirectTo: '/comptabilite/tresorerie' },
          { path: 'tresorerie', pathMatch: 'full', redirectTo: '/comptabilite/tresorerie' },
          { path: 'depenses', pathMatch: 'full', redirectTo: '/comptabilite/depenses' },
        ],
      },
      { path: 'tresorerie', pathMatch: 'full', redirectTo: '/comptabilite/tresorerie' },
      { path: 'depenses', pathMatch: 'full', redirectTo: '/comptabilite/depenses' },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/notifications/presentation/notifications.page').then((m) => m.NotificationsPage),
      },
      {
        path: 'audit',
        canActivate: [usersGuard],
        loadComponent: () => import('./features/audit/presentation/audit.page').then((m) => m.AuditPage),
      },
      {
        path: 'parametres',
        canActivate: [settingsGuard],
        loadComponent: () =>
          import('./features/settings/presentation/company-settings.page').then((m) => m.CompanySettingsPage),
      },
      {
        path: 'utilisateurs',
        loadComponent: () =>
          import('./features/users/presentation/users-section').then((m) => m.UsersSection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            redirectTo: '/parametres?section=users',
          },
          {
            path: 'mon-compte',
            loadComponent: () =>
              import('./features/auth/presentation/profile.page').then((m) => m.ProfilePage),
          },
        ],
      },
      {
        path: 'produits',
        data: { productFamily: 'all' },
        canActivate: [productsGuard],
        loadComponent: () =>
          import('./features/products/presentation/products.page').then((m) => m.ProductsPage),
      },
      {
        path: 'materiel-solaire',
        data: { productFamily: 'solar' },
        canActivate: [productsGuard],
        loadComponent: () =>
          import('./features/products/presentation/products.page').then((m) => m.ProductsPage),
      },
      {
        path: 'materiel-agricole',
        data: { productFamily: 'agricultural' },
        canActivate: [productsGuard],
        loadComponent: () =>
          import('./features/products/presentation/products.page').then((m) => m.ProductsPage),
      },
      {
        path: 'materiel-plomberie',
        data: { productFamily: 'plumbing' },
        canActivate: [productsGuard],
        loadComponent: () =>
          import('./features/products/presentation/products.page').then((m) => m.ProductsPage),
      },
      {
        path: 'electricite',
        data: { productFamily: 'electricity' },
        canActivate: [productsGuard],
        loadComponent: () =>
          import('./features/products/presentation/products.page').then((m) => m.ProductsPage),
      },
      {
        path: 'approvisionnements',
        loadComponent: () =>
          import('./features/procurement/presentation/procurement-section').then((m) => m.ProcurementSection),
        children: [
          {
            path: 'fournisseurs',
            canActivate: [suppliersGuard],
            loadComponent: () =>
              import('./features/procurement/presentation/suppliers.page').then((m) => m.SuppliersPage),
          },
          {
            path: 'commandes',
            canActivate: [suppliersGuard],
            loadComponent: () =>
              import('./features/procurement/presentation/purchase-orders.page').then(
                (m) => m.PurchaseOrdersPage,
              ),
          },
          {
            path: 'receptions',
            canActivate: [suppliersGuard],
            loadComponent: () =>
              import('./features/procurement/presentation/goods-receipts.page').then(
                (m) => m.GoodsReceiptsPage,
              ),
          },
          {
            path: 'retours',
            canActivate: [supplierReturnsGuard],
            loadComponent: () =>
              import('./features/procurement/presentation/supplier-returns.page').then(
                (m) => m.SupplierReturnsPage,
              ),
          },
          { path: '', pathMatch: 'full', redirectTo: 'fournisseurs' },
        ],
      },
      {
        path: 'magasins',
        pathMatch: 'full',
        canActivate: [storesSettingsGuard],
        loadComponent: () => import('./features/stores/presentation/stores.page').then((m) => m.StoresPage),
      },
      {
        path: 'stocks',
        loadComponent: () =>
          import('./features/inventory/presentation/inventory-section').then((m) => m.InventorySection),
        children: [
          {
            path: '',
            pathMatch: 'full',
            canActivate: [stockAlertsGuard],
            loadComponent: () =>
              import('./features/inventory/presentation/inventory.page').then((m) => m.InventoryPage),
          },
          {
            path: 'transferts',
            canActivate: [stockAlertsGuard],
            data: { mode: 'transfers' },
            loadComponent: () =>
              import('./features/inventory/presentation/stock-workflows.page').then(
                (m) => m.StockWorkflowsPage,
              ),
          },
          {
            path: 'inventaires',
            canActivate: [stockAlertsGuard],
            data: { mode: 'counts' },
            loadComponent: () =>
              import('./features/inventory/presentation/stock-workflows.page').then(
                (m) => m.StockWorkflowsPage,
              ),
          },
          {
            path: 'alertes',
            canActivate: [stockAlertsGuard],
            loadComponent: () =>
              import('./features/dashboard/presentation/stock-alerts.page').then((m) => m.StockAlertsPage),
          },
        ],
      },
      {
        path: 'ventes',
        loadComponent: () =>
          import('./features/sales/presentation/sales-section').then((m) => m.SalesSection),
        children: [
          {
            path: 'tickets',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/cash-tickets.page').then((m) => m.CashTicketsPage),
          },
          {
            path: 'archives-pdf',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/sales-pdf-archive.page').then(
                (m) => m.SalesPdfArchivePage,
              ),
          },
          {
            path: 'proformas',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/proformas.page').then((m) => m.ProformasPage),
          },
          {
            path: 'proformas/:id/modifier',
            redirectTo: 'nouvelle/proforma/:id',
          },
          {
            path: 'proformas/:id',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/proformas.page').then((m) => m.ProformasPage),
          },
          {
            path: 'reglements/commande/:id/affectations',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/payment-allocations.page').then(
                (m) => m.PaymentAllocationsPage,
              ),
          },
          {
            path: 'reglements/commande/:id',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/order-payments.page').then((m) => m.OrderPaymentsPage),
          },
          {
            path: 'avoirs',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/credit-directory.page').then(
                (m) => m.CreditDirectoryPage,
              ),
          },
          {
            path: 'factures/:id/avoirs',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/credit-notes.page').then((m) => m.CreditNotesPage),
          },
          {
            path: 'factures/commande/:id',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/invoices.page').then((m) => m.InvoicesPage),
          },
          {
            path: 'factures',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/invoices.page').then((m) => m.InvoicesPage),
          },
          {
            path: 'clients',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/customers.page').then((m) => m.CustomersPage),
          },
          {
            path: 'commandes',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/orders.page').then((m) => m.OrdersPage),
          },
          {
            path: 'commandes/:id',
            canActivate: [ordersReadGuard],
            loadComponent: () =>
              import('./features/sales/presentation/orders.page').then((m) => m.OrdersPage),
          },
          {
            path: 'nouvelle/:kind/:id/:orderId',
            canActivate: [saleCreationGuard],
            loadComponent: () =>
              import('./features/sales/presentation/sales-document-builder.page').then(
                (m) => m.SalesDocumentBuilderPage,
              ),
          },
          {
            path: 'nouvelle/:kind/:id',
            canActivate: [saleCreationGuard],
            loadComponent: () =>
              import('./features/sales/presentation/sales-document-builder.page').then(
                (m) => m.SalesDocumentBuilderPage,
              ),
          },
          {
            path: 'nouvelle',
            canActivate: [saleCreationGuard],
            loadComponent: () =>
              import('./features/sales/presentation/sales-document-builder.page').then(
                (m) => m.SalesDocumentBuilderPage,
              ),
          },
          { path: '', pathMatch: 'full', redirectTo: 'commandes' },
        ],
      },
      { path: 'mon-compte', pathMatch: 'full', redirectTo: 'utilisateurs/mon-compte' },
      {
        path: 'acces-refuse',
        loadComponent: () => import('./layout/forbidden.page').then((m) => m.ForbiddenPage),
      },
      {
        path: '**',
        loadComponent: () => import('./layout/not-found.page').then((m) => m.NotFoundPage),
      },
    ],
  },
];
