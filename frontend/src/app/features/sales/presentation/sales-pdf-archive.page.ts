import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { apiPath } from '../../../core/api/api-contract';
import { errorMessage } from '../../../core/api/http-error';
import { PageHeaderComponent } from '../../../shared/ui/page-header.component';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { SessionService } from '../../auth/application/session.service';

interface ArchivedPdf {
  id: string;
  kind: 'PROFORMA' | 'INVOICE';
  number: string;
  createdAt: string;
}

@Component({
  selector: 'app-sales-pdf-archive',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, PageHeaderComponent, FeedbackComponent],
  template: `
    <section class="sales-page" aria-label="Archives PDF">
      <app-page-header
        eyebrow="DOCUMENTS"
        heading="Archives PDF"
        description="Copies conservées des devis et factures émis."
      />
      <button type="button" class="secondary" (click)="load()" [disabled]="loading()">Actualiser</button>
      @if (session.can('sales.manage')) {
        <button type="button" class="secondary" (click)="sync()" [disabled]="loading()">
          Archiver les anciens documents
        </button>
      }
      <app-feedback [message]="error()" kind="error" />
      @if (loading()) {
        <p>Chargement des archives…</p>
      } @else if (!records().length) {
        <p>Aucune archive disponible.</p>
      } @else {
        <p>{{ records().length }} document(s) conservé(s)</p>
        <div class="ui-table" role="region" aria-label="Devis et factures archivés" tabindex="0">
          <table>
            <thead>
              <tr>
                <th>Type</th>
                <th>Numéro</th>
                <th>Archivé le</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (record of records(); track record.id) {
                <tr>
                  <td>{{ record.kind === 'PROFORMA' ? 'Devis' : 'Facture' }}</td>
                  <td>{{ record.number }}</td>
                  <td>{{ record.createdAt | date: 'dd/MM/yyyy HH:mm' : 'Africa/Dakar' }}</td>
                  <td>
                    <button
                      type="button"
                      class="secondary"
                      (click)="download(record)"
                      [disabled]="busy() === record.id"
                    >
                      Télécharger PDF
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class SalesPdfArchivePage {
  private readonly http = inject(HttpClient);
  readonly session = inject(SessionService);
  readonly records = signal<ArchivedPdf[]>([]);
  readonly loading = signal(false);
  readonly busy = signal('');
  readonly error = signal('');

  constructor() {
    this.load();
  }

  load() {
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
