import { ShortRefPipe } from '../../../shared/ui/short-ref.pipe';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { apiPath } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { SessionService } from '../../auth/application/session.service';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { PluralPipe } from '../../../shared/ui/plural.pipe';
import { PaginationComponent } from '../../../shared/ui/pagination.component';

interface ArchivedPdf {
  id: string;
  kind: 'PROFORMA' | 'INVOICE';
  number: string;
  createdAt: string;
}

@Component({
  selector: 'app-sales-pdf-archive',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ShortRefPipe,
    ApplicationDatePipe,
    EmptyStateComponent,
    FeedbackComponent,
    PageHeaderComponent,
    PluralPipe,
    PaginationComponent,
  ],
  template: `
    <app-page-header
      eyebrow="VENTES"
      heading="Archives PDF"
      description="Copies conservées des devis et des factures émis."
    >
      @if (session.can('sales.manage')) {
        <button type="button" class="secondary" (click)="sync()" [disabled]="loading()">
          Archiver les anciens documents
        </button>
      }
    </app-page-header>
    <app-feedback [message]="error()" kind="error" />
    <section class="panel" aria-label="Documents archivés">
      <div class="ui-toolbar">
        <label class="ui-field"
          >Recherche
          <input
            type="search"
            maxlength="120"
            placeholder="Numéro du document"
            [value]="query()"
            (input)="setQuery($any($event.target).value)"
          />
        </label>
        <label class="ui-field"
          >Type
          <select [value]="kind()" (change)="setKind($any($event.target).value)">
            <option value="">Tous</option>
            <option value="INVOICE">Factures</option>
            <option value="PROFORMA">Devis proforma</option>
          </select>
        </label>
        <button type="button" class="secondary" (click)="load()" [disabled]="loading()">Actualiser</button>
      </div>
      @if (loading()) {
        <p role="status">Chargement des archives…</p>
      } @else if (!shown().length) {
        <app-empty-state
          heading="Aucune archive disponible"
          description="Les devis et les factures émis sont conservés ici. Vérifiez la recherche."
        />
      } @else {
        <p class="list-summary">
          <strong>{{ shown().length }}</strong>
          {{ shown().length | plural: 'document conservé' : 'documents conservés' }}
        </p>
        <div class="ui-table" role="region" aria-label="Liste des archives" tabindex="0">
          <table>
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Numéro</th>
                <th scope="col">Archivé le</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (record of visibleRecords(); track record.id) {
                <tr>
                  <td>{{ record.kind === 'PROFORMA' ? 'Devis proforma' : 'Facture' }}</td>
                  <td>{{ record.number | shortRef }}</td>
                  <td>{{ record.createdAt | appDate: 'dd/MM/yyyy HH:mm' }}</td>
                  <td>
                    <button
                      type="button"
                      class="secondary table-action table-action--view"
                      (click)="download(record)"
                      [disabled]="busy() === record.id"
                    >
                      Télécharger le PDF
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (totalPages() > 1) {
          <app-pagination [page]="page()" [pages]="totalPages()" (change)="page.set($event)" />
        }
      }
    </section>
  `,
})
export class SalesPdfArchivePage {
  private readonly http = inject(HttpClient);
  readonly session = inject(SessionService);
  readonly records = signal<ArchivedPdf[]>([]);
  readonly query = signal('');
  readonly kind = signal('');
  readonly page = signal(1);
  private readonly pageSize = 20;
  readonly shown = computed(() => {
    const query = this.query().trim().toLowerCase();
    return this.records().filter(
      (record) =>
        (!this.kind() || record.kind === this.kind()) && record.number.toLowerCase().includes(query),
    );
  });
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.shown().length / this.pageSize)));
  readonly visibleRecords = computed(() => {
    const start = (this.page() - 1) * this.pageSize;
    return this.shown().slice(start, start + this.pageSize);
  });
  readonly loading = signal(false);
  readonly busy = signal('');
  readonly error = signal('');

  constructor() {
    this.load();
  }

  setQuery(value: string): void {
    this.query.set(value);
    this.page.set(1);
  }

  setKind(value: string): void {
    this.kind.set(value);
    this.page.set(1);
  }

  load() {
    this.page.set(1);
    this.loading.set(true);
    this.error.set('');
    this.http.get<ArchivedPdf[]>(apiPath('/sales-records/archives')).subscribe({
      next: (items) => {
        this.records.set(items);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.loading.set(false);
      },
    });
  }

  download(record: ArchivedPdf) {
    this.busy.set(record.id);
    this.error.set('');
    this.http.get(apiPath(`/sales-records/archives/${record.id}/pdf`), { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${record.kind === 'PROFORMA' ? 'devis' : 'facture'}-${record.number.replace(/[^a-z0-9-]/gi, '-')}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.busy.set('');
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.busy.set('');
      },
    });
  }

  sync() {
    this.loading.set(true);
    this.error.set('');
    this.http.post<{ saved: number }>(apiPath('/sales-records/archives/sync'), {}).subscribe({
      next: () => this.load(),
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.loading.set(false);
      },
    });
  }
}
