import { HttpClient } from '@angular/common/http';
import type { ValidationPayment } from '../domain/validation-payment';
import { openTicketWindow, printCashTicket, requestTicket } from './cash-ticket-printer';
import { ProformaValidationDialogComponent } from './proforma-validation-dialog.component';
import { TrimZerosPipe } from '../../../shared/ui/trim-zeros.pipe';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, finalize, forkJoin, map, of } from 'rxjs';
import { AutoFilterSubmitDirective } from '../../../shared/ui/auto-filter-submit.directive';
import { errorMessage } from '../../../core/api/http-error';
import { ConfirmComponent } from '../../../shared/ui/confirm.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { StatusBadgeComponent } from '../../../shared/ui/status-badge.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { ApplicationPreferencesService } from '../../settings/application/application-preferences.service';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { ProductsApi } from '../../products/infrastructure/products.api';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import { CustomersApi } from '../infrastructure/customers.api';
import { ProformaApi } from '../infrastructure/proforma.api';
import { ProformaTicketButtonComponent } from './proforma-ticket-button.component';
import { SalesDocumentButtonComponent } from './sales-document-button.component';
import { SalesWhatsAppShareButtonComponent } from './sales-whatsapp-share-button.component';
import type { ConvertedOrder } from '../domain/proforma-conversion.contract';
import type { Customer } from '../domain/customer.contract';
import {
  actionLabels,
  canValidateProforma,
  expectedStatus,
  proformaActions,
  proformaLabels,
  proformaStatuses,
  type Proforma,
  type ProformaAction,
  type ProformaStatus,
  type parseProformaPage,
} from '../domain/proforma-view.contract';
import { PluralPipe } from '../../../shared/ui/plural.pipe';

@Component({
  selector: 'app-proformas-page',
  host: { class: 'sales-page sales-page--proformas' },
  imports: [
    PluralPipe,
    TrimZerosPipe,
    AutoFilterSubmitDirective,
    ApplicationDatePipe,
    RouterLink,
    ConfirmComponent,
    EmptyStateComponent,
    FeedbackComponent,
    PageHeaderComponent,
    PaginationComponent,
    StatusBadgeComponent,
    UiIconComponent,
    ProformaTicketButtonComponent,
    ProformaValidationDialogComponent,
    SalesDocumentButtonComponent,
    SalesWhatsAppShareButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './proformas.page.html',
})
export class ProformasPage {
  private readonly api = inject(ProformaApi);
  private readonly customers = inject(CustomersApi);
  private readonly products = inject(ProductsApi);
  private readonly stores = inject(StoresApi);
  private readonly destroy = inject(DestroyRef);
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  readonly preferences = inject(ApplicationPreferencesService);
  readonly session = inject(SessionService);
  readonly labels = proformaLabels;
  readonly statuses = proformaStatuses;
  readonly actionLabels = { ...actionLabels, validate: 'Valider le devis' };
  readonly actions = (item: Proforma): ProformaAction[] =>
    proformaActions(item).filter((action) => action === 'cancel' || action === 'expire');
  readonly canValidate = canValidateProforma;
  readonly money = formatMoney;
  readonly result = signal<ReturnType<typeof parseProformaPage> | null>(null);
  readonly detail = signal<Proforma | null>(null);
  readonly routeDetail = signal(false);
  readonly customerNames = signal<Record<string, string>>({});
  readonly customerDetails = signal<Record<string, Customer>>({});
  readonly productNames = signal<Record<string, string>>({});
  readonly storeNames = signal<Record<string, string>>({});
  readonly query = signal('');
  readonly status = signal<ProformaStatus | ''>('');
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly success = signal('');
  readonly pending = signal<ProformaAction | 'validate' | null>(null);
  readonly linkedOrder = signal<ConvertedOrder | null>(null);
  readonly linkChecked = signal(false);
  readonly linkLoading = signal(false);
  private detailRequestId = 0;

  constructor() {
    this.route.paramMap
      .pipe(
        map((params) => params.get('id')),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroy),
      )
      .subscribe((id) => {
        this.routeDetail.set(!!id);
        if (id) {
          this.open(id);
        } else {
          this.detail.set(null);
          this.load(1);
        }
      });
    if (this.session.can('stores.read')) {
      this.stores
        .list(true)
        .pipe(takeUntilDestroyed(this.destroy))
        .subscribe({
          next: (items) => this.storeNames.set(Object.fromEntries(items.map((item) => [item.id, item.name]))),
          error: () => undefined,
        });
    }
  }

  filter(query: string, status: string): void {
    if (this.loading() || this.busy() || this.pending()) return;
    this.error.set('');
    this.query.set(query.trim());
    this.status.set(this.statuses.find((item) => item === status) ?? '');
    this.load(1);
  }

  load(page = this.result()?.page ?? 1): void {
    if (this.loading() || this.busy() || this.pending() || page < 1) return;
    this.loading.set(true);
    this.api
      .search(page, this.query(), this.status())
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (data) => {
          this.result.set(data);
          const namedCustomers = data.items.filter((item) => item.customerName !== null);
          this.customerNames.update((names) => ({
            ...names,
            ...Object.fromEntries(
              namedCustomers.flatMap((item) =>
                item.customerName ? [[item.customerId, item.customerName]] : [],
              ),
            ),
          }));
          this.loadCustomerNames(
            data.items.filter((item) => item.customerName === null).map((item) => item.customerId),
          );
        },
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
        },
      });
  }

  private loadCustomerNames(ids: string[], includeDetails = false): void {
    const missing = [...new Set(ids)].filter(
      (id) => !this.customerNames()[id] || (includeDetails && !this.customerDetails()[id]),
    );
    if (!missing.length) return;
    forkJoin(missing.map((id) => this.customers.get(id).pipe(catchError(() => of(null)))))
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe((items) => {
        const validCustomers = items.filter((item): item is Customer => item !== null);
        this.customerNames.update((names) => ({
          ...names,
          ...Object.fromEntries(validCustomers.map((item) => [item.id, item.name])),
        }));
        this.customerDetails.update((details) => ({
          ...details,
          ...Object.fromEntries(validCustomers.map((item) => [item.id, item])),
        }));
      });
  }

  editState(item: Proforma) {
    const productIds = [...new Set(item.lines.map((line) => line.productId))];
    return {
      proforma: item,
      customer: this.customerDetails()[item.customerId] ?? null,
      customerName: this.customerNames()[item.customerId] ?? item.customerName,
      productNames: Object.fromEntries(
        productIds.flatMap((id) => (this.productNames()[id] ? [[id, this.productNames()[id]]] : [])),
      ),
    };
  }

  open(id: string): void {
    const requestId = ++this.detailRequestId;
    this.detail.set(null);
    this.linkedOrder.set(null);
    this.linkChecked.set(false);
    this.error.set('');
    this.busy.set(true);
    this.api
      .get(id)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (requestId === this.detailRequestId) this.busy.set(false);
        }),
      )
      .subscribe({
        next: (item) => {
          if (requestId !== this.detailRequestId) return;
          if (item.id !== id) {
            this.error.set('Identifiant de devis incohérent.');
            return;
          }
          this.detail.set(item);
          this.checkLink(item);
          this.loadCustomerNames([item.customerId], true);
          if (!this.session.can('products.read')) return;
          const ids = [...new Set(item.lines.map((line) => line.productId))];
          forkJoin(ids.map((productId) => this.products.get(productId).pipe(catchError(() => of(null)))))
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe((products) =>
              this.productNames.update((names) => ({
                ...names,
                ...Object.fromEntries(
                  products
                    .filter((product) => product !== null)
                    .map((product) => [product.id, product.name + ' · ' + product.sku]),
                ),
              })),
            );
        },
        error: (error: unknown) => {
          if (requestId === this.detailRequestId) this.error.set(errorMessage(error));
        },
      });
  }

  private checkLink(item: Proforma): void {
    this.linkedOrder.set(null);
    this.linkChecked.set(false);
    if (item.status !== 'ACCEPTED') return;
    this.linkLoading.set(true);
    this.api
      .linkedOrder(item)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.linkLoading.set(false)),
      )
      .subscribe({
        next: (order) => {
          if (this.detail()?.id !== item.id) return;
          this.linkedOrder.set(order);
          this.linkChecked.set(true);
        },
        error: (error: unknown) => {
          if (this.detail()?.id === item.id) this.error.set(errorMessage(error));
        },
      });
  }

  askValidate(item = this.detail()): void {
    if (
      !item ||
      !this.canValidate(item) ||
      this.linkedOrder() ||
      this.linkLoading() ||
      this.loading() ||
      this.busy() ||
      this.pending() ||
      !this.session.can('sales.manage')
    )
      return;
    this.error.set('');
    this.success.set('');
    this.detail.set(item);
    this.pending.set('validate');
  }

  private validate(item: Proforma, payment: ValidationPayment): void {
    this.busy.set(true);
    // Ouverte pendant le clic : après la réponse du serveur, le navigateur la bloquerait.
    const popup = payment.mode === 'FULL' ? openTicketWindow() : null;
    this.api
      .validate(item, payment)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (order) => {
          this.busy.set(false);
          this.pending.set(null);
          // Rester sur le devis : son statut se met à jour et le ticket est imprimable aussitôt.
          this.success.set('Devis validé. Commande ' + order.number + ' confirmée.');
          if (popup) this.printTicket(popup, item.id);
          if (this.routeDetail()) this.open(item.id);
          else {
            this.detail.set(null);
            this.load(1);
          }
        },
        error: (error: unknown) => {
          popup?.close();
          this.busy.set(false);
          this.pending.set(null);
          const message = errorMessage(error) + ' Vérifiez le devis avant de relancer la validation.';
          if (this.routeDetail()) this.open(item.id);
          else {
            this.detail.set(null);
            this.load(1);
          }
          this.error.set(message);
        },
      });
  }

  private printTicket(popup: Window, proformaId: string): void {
    requestTicket(this.http, 'proforma', proformaId)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (ticket) => printCashTicket(popup, ticket),
        error: (error: unknown) => {
          popup.close();
          this.error.set(errorMessage(error));
        },
      });
  }

  refreshLink(): void {
    const item = this.detail();
    if (item && !this.busy() && !this.pending() && !this.linkLoading()) this.checkLink(item);
  }

  ask(action: ProformaAction): void {
    const item = this.detail();
    if (
      !item ||
      this.busy() ||
      this.loading() ||
      this.pending() ||
      !this.session.can('sales.manage') ||
      !this.actions(item).includes(action)
    )
      return;
    this.error.set('');
    this.success.set('');
    this.pending.set(action);
  }

  askItem(item: Proforma, action: ProformaAction): void {
    if (
      this.busy() ||
      this.loading() ||
      this.pending() ||
      !this.session.can('sales.manage') ||
      !this.actions(item).includes(action)
    )
      return;
    this.error.set('');
    this.success.set('');
    this.detail.set(item);
    this.pending.set(action);
  }

  apply(payment?: ValidationPayment): void {
    const item = this.detail();
    const action = this.pending();
    if (action === 'validate') {
      if (payment && item && this.canValidate(item) && !this.busy() && this.session.can('sales.manage'))
        this.validate(item, payment);
      return;
    }
    if (
      !item ||
      !action ||
      this.busy() ||
      !this.session.can('sales.manage') ||
      !this.actions(item).includes(action)
    )
      return;
    this.busy.set(true);
    this.api
      .action(item.id, action)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (updated) => {
          this.busy.set(false);
          this.pending.set(null);
          if (updated.id !== item.id || updated.status !== expectedStatus[action]) {
            this.detail.set(null);
            this.error.set('État non confirmé. Consultez de nouveau le devis.');
          } else {
            this.detail.set(updated);
            this.checkLink(updated);
            this.success.set('Statut du devis : ' + this.labels[updated.status] + '.');
          }
          if (!this.routeDetail()) this.load(1);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.pending.set(null);
          if (!this.routeDetail()) this.detail.set(null);
          this.error.set(errorMessage(error) + ' Consultez de nouveau le devis avant toute nouvelle action.');
          if (!this.routeDetail()) this.load(1);
        },
      });
  }
}
