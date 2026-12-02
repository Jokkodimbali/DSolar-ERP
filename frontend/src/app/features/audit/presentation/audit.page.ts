import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, forkJoin } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent, type UiIcon } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import {
  blankFilters,
  normalizeFilters,
  type AuditFilters,
  type parseAuditPage,
  type parseAuditSummary,
} from '../domain/audit.contract';
import { AuditApi } from '../infrastructure/audit.api';
import { UsersApi } from '../../users/infrastructure/users.api';
import { StoresApi } from '../../stores/infrastructure/stores.api';
import type { Store } from '../../stores/domain/store.contract';
import type { ManagedUser } from '../../users/domain/users.contract';

@Component({
  selector: 'app-audit-page',
  imports: [DatePipe, FeedbackComponent, UiIconComponent],
  templateUrl: './audit.page.html',
  styleUrl: './audit.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuditPage {
  private readonly api = inject(AuditApi);
  private readonly usersApi = inject(UsersApi);
  private readonly storesApi = inject(StoresApi);
  private readonly session = inject(SessionService);
  private readonly destroy = inject(DestroyRef);
  readonly draft = signal(blankFilters());
  readonly active = signal(blankFilters());
  readonly page = signal<ReturnType<typeof parseAuditPage> | null>(null);
  readonly summary = signal<ReturnType<typeof parseAuditSummary> | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly pageNumber = signal(1);
  readonly users = signal<ManagedUser[]>([]);
  readonly stores = signal<Store[]>([]);
  private cursors: (string | undefined)[] = [undefined];

  constructor() {
    this.usersApi
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (items) => this.users.set(items), error: () => this.users.set([]) });
    this.storesApi
      .list()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({ next: (items) => this.stores.set(items), error: () => this.stores.set([]) });
    this.search();
  }

  actorName(id: string | null): string {
    if (!id) return 'Système';
    const user = this.users().find((item) => item.id === id);
    return user ? `${user.nomComplet} · ${user.email}` : 'Utilisateur non disponible';
  }

  storeName(id: string | null): string {
    if (!id) return 'Périmètre global';
    const store = this.stores().find((item) => item.id === id);
    return store ? `${store.name} · ${store.code}` : 'Magasin non disponible';
  }

  actionLabel(value: string): string {
    const labels: Record<string, string> = {
      CREATE: 'Création',
      CREATED: 'Création',
      UPDATE: 'Modification',
      UPDATED: 'Modification',
      DELETE: 'Suppression',
      DELETED: 'Suppression',
      LOGIN: 'Connexion',
      LOGOUT: 'Déconnexion',
      CONFIRM: 'Confirmation',
      CONFIRMED: 'Confirmée',
      CANCEL: 'Annulation',
      CANCELLED: 'Annulée',
      DISABLE: 'Désactivation',
      DISABLED: 'Désactivé',
      ENABLE: 'Réactivation',
      ENABLED: 'Réactivé',
      ACTIVATE: 'Activation',
      ACTIVATED: 'Activé',
      RECEIVE: 'Réception',
      RECEIVED: 'Réception',
      RETURN: 'Retour',
      RETURNED: 'Retour enregistré',
      ADJUST: 'Ajustement',
      APPROVED: 'Approuvé',
      TRANSFER: 'Transfert',
      LOW: 'Faible',
      STOCK: 'Stock',
      DELIVERY: 'Bon de livraison',
      INVOICE: 'Facture',
      PROFORMA: 'Devis pro forma',
      PAYMENT: 'Paiement',
      PAID: 'Paiement enregistré',
    };
    const normalized = value
      .toUpperCase()
      .split(/[.:_\s-]+/)
      .filter(Boolean);
    return normalized.map((part) => labels[part] ?? part.toLocaleLowerCase('fr')).join(' · ');
  }

  entityLabel(value: string): string {
    const labels: Record<string, string> = {
      USER: 'Utilisateur',
      STORE: 'Magasin',
      PRODUCT: 'Produit',
      ORDER: 'Commande',
      INVOICE: 'Facture',
      DELIVERY_NOTE: 'Bon de livraison',
      PROFORMA: 'Devis pro forma',
      PURCHASE_ORDER: 'Commande fournisseur',
      GOODS_RECEIPT: 'Réception fournisseur',
      SUPPLIER_RETURN: 'Retour fournisseur',
      STOCK: 'Stock',
      STOCK_COUNT: 'Inventaire',
      EXPENSE: 'Dépense',
      PAYMENT: 'Paiement',
    };
    const normalized = value
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[-\s]+/g, '_')
      .toUpperCase();
    return labels[normalized] ?? normalized.replace(/_/g, ' ').toLocaleLowerCase('fr');
  }

  actionDescription(action: string, entityType: string): string {
    const operation = action.toUpperCase();
    const entity = this.entityLabel(entityType).toLocaleLowerCase('fr');
    if (operation.includes('DELETE')) return `a supprimé : ${entity}`;
    if (operation.includes('CANCEL')) return `a annulé : ${entity}`;
    if (operation.includes('CREATE') || operation.includes('REGISTER')) return `a créé : ${entity}`;
    if (operation.includes('APPROVE') || operation.includes('CONFIRM')) return `a confirmé : ${entity}`;
    if (operation.includes('RECEIV')) return `a réceptionné : ${entity}`;
    if (operation.includes('RETURN')) return `a enregistré un retour : ${entity}`;
    if (operation.includes('DISABL')) return `a désactivé : ${entity}`;
    if (operation.includes('ENABL')) return `a réactivé : ${entity}`;
    if (operation.includes('ACTIVAT')) return `a activé : ${entity}`;
    if (operation.includes('LOW_STOCK')) return 'a reçu une alerte de stock bas';
    if (operation.includes('UPDATE') || operation.includes('ADJUST')) return `a modifié : ${entity}`;
    if (operation.includes('LOGIN')) return 's’est connecté';
    if (operation.includes('LOGOUT')) return 's’est déconnecté';
    if (operation.includes('PAYMENT') || operation.includes('PAID')) return `a enregistré : ${entity}`;
    return `a effectué l’action « ${this.actionLabel(action)} » sur : ${entity}`;
  }

  update(key: keyof AuditFilters, value: string): void {
    this.draft.update((filters) => ({ ...filters, [key]: value }));
  }

  filterCount(): number {
    return Object.values(this.active()).filter(Boolean).length;
  }

  actionTone(action: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
    const normalized = action.toUpperCase();
    if (normalized.includes('DELETE')) return 'danger';
    if (normalized.includes('CANCEL') || normalized.includes('DISABL') || normalized.includes('REJECT'))
      return 'warning';
    if (normalized.includes('CREATE') || normalized.includes('RECEIV') || normalized.includes('CONFIRM'))
      return 'success';
    if (normalized.includes('LOGIN') || normalized.includes('LOGOUT')) return 'neutral';
    return 'info';
  }

  actionIcon(action: string): UiIcon {
    const normalized = action.toUpperCase();
    if (normalized.includes('DELETE')) return 'trash';
    if (normalized.includes('CREATE')) return 'plus';
    if (normalized.includes('RECEIV') || normalized.includes('STOCK')) return 'box';
    if (normalized.includes('LOGIN') || normalized.includes('LOGOUT')) return 'user';
    if (normalized.includes('CONFIRM') || normalized.includes('APPROV')) return 'check';
    if (normalized.includes('LOW') || normalized.includes('FAIL') || normalized.includes('REJECT'))
      return 'alert';
    return 'refresh';
  }

  reset(): void {
    if (this.loading()) return;
    this.draft.set(blankFilters());
    this.search();
  }

  search(): void {
    if (this.loading() || !this.session.can('users.manage')) return;
    try {
      const filters = normalizeFilters(this.draft());
      this.active.set(filters);
      this.fetch([undefined]);
    } catch (error: unknown) {
      this.error.set(error instanceof Error ? error.message : 'Filtres invalides.');
    }
  }

  next(): void {
    const cursor = this.page()?.nextCursor;
    if (cursor) this.fetch([...this.cursors, cursor]);
  }

  previous(): void {
    if (this.cursors.length > 1) this.fetch(this.cursors.slice(0, -1));
  }

  private fetch(cursors: (string | undefined)[]): void {
    if (this.loading() || !this.session.can('users.manage')) return;
    this.loading.set(true);
    this.error.set('');
    this.page.set(null);
    this.summary.set(null);
    const filters = this.active();
    forkJoin({
      page: this.api.list(filters, cursors[cursors.length - 1]),
      summary: this.api.summary(filters),
    })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: ({ page, summary }) => {
          this.cursors = cursors;
          this.pageNumber.set(cursors.length);
          this.page.set(page);
          this.summary.set(summary);
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }
}
