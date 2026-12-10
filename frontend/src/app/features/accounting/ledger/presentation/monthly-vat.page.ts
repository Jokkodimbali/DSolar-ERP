import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { apiPath } from '../../../../core/api/api-contract';
import { errorMessage } from '../../../../core/api/http-error';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';

interface VatRow {
  id: string;
  reference: string;
  issuedAt: string;
  vat: string | null;
  ht?: string | null;
  ttc?: string | null;
  customer?: string;
  supplier?: string;
  supplierTaxId?: string | null;
  deductible?: boolean;
}
interface VatStatement {
  month: string;
  complete: boolean;
  warnings: string[];
  totals: {
    collected: string;
    credited: string;
    deductible: string;
    payable: string;
    credit: string;
    net: string;
  };
  rates: { exemptHt: string; standardHt: string; standardVat: string };
  sales: VatRow[];
  creditNotes: VatRow[];
  purchases: VatRow[];
}

@Component({
  selector: 'app-monthly-vat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './monthly-vat.page.css',
  template: `
    <section class="panel monthly-vat-page">
      <header>
        <p class="eyebrow">FISCALITÉ</p>
        <h2>Tableau mensuel de TVA</h2>
        <p>
          Factures émises, avoirs et factures fournisseurs archivées. Vérifiez les montants avant la
          déclaration officielle.
        </p>
      </header>
      <label class="ui-field monthly-vat-period"
        >Période <input type="month" [value]="month()" (change)="selectMonth($event)"
      /></label>
      @if (loading()) {
        <p role="status">Calcul de la période…</p>
      }
      @if (error()) {
        <p role="alert" class="error">{{ error() }}</p>
      }
      @if (statement(); as data) {
        @if (!data.complete) {
          <div role="alert" class="monthly-vat-warning">
            <strong>Déclaration à vérifier : pièces historiques incomplètes.</strong>
            @for (warning of data.warnings; track warning) {
              <p>{{ warning }}</p>
            }
          </div>
        }
        <dl class="metrics monthly-vat-metrics">
          <div>
            <dt>TVA collectée</dt>
            <dd>{{ money(data.totals.collected) }}</dd>
          </div>
          <div>
            <dt>Avoirs émis</dt>
            <dd>{{ money(data.totals.credited) }}</dd>
          </div>
          <div>
            <dt>TVA fournisseur déductible</dt>
            <dd>{{ money(data.totals.deductible) }}</dd>
          </div>
          <div>
            <dt>TVA à payer</dt>
            <dd>{{ money(data.totals.payable) }}</dd>
          </div>
          <div>
            <dt>Crédit de TVA</dt>
            <dd>{{ money(data.totals.credit) }}</dd>
          </div>
        </dl>
        <section class="monthly-vat-calculation" aria-label="Calcul de la TVA du mois">
          <h3>Calcul de la TVA du mois</h3>
          <div class="monthly-vat-rates">
            <p>
              <span>Ventes à 0 % · base HT</span><strong>{{ money(data.rates.exemptHt) }}</strong>
            </p>
            <p>
              <span>Ventes à 18 % · base HT</span><strong>{{ money(data.rates.standardHt) }}</strong>
            </p>
            <p>
              <span>TVA des lignes à 18 %</span><strong>{{ money(data.rates.standardVat) }}</strong>
            </p>
          </div>
          <div class="monthly-vat-equation">
            <p>
              <span>TVA collectée sur les ventes</span><strong>{{ money(data.totals.collected) }}</strong>
            </p>
            <p>
              <span>− TVA annulée par les avoirs clients</span
              ><strong>− {{ money(data.totals.credited) }}</strong>
            </p>
            <p>
              <span>− TVA déductible des factures fournisseurs</span
              ><strong>− {{ money(data.totals.deductible) }}</strong>
            </p>
            <p class="monthly-vat-result">
              <span>Solde du mois</span><strong>{{ money(data.totals.net) }}</strong>
            </p>
          </div>
          <div class="monthly-vat-outcome" role="status">
            @if (data.totals.credit !== '0.00') {
              <strong>Crédit de TVA : {{ money(data.totals.credit) }}</strong>
            } @else {
              <strong>TVA à payer : {{ money(data.totals.payable) }}</strong>
            }
            @if (!data.complete) {
              <span>Montant provisoire : des pièces fiscales doivent être vérifiées.</span>
            }
          </div>
        </section>
        <h3>Factures clients émises</h3>
        <div class="ui-table" role="region" aria-label="TVA des ventes" tabindex="0">
          <table>
            <thead>
              <tr>
                <th>Facture</th>
                <th>Date</th>
                <th>Client</th>
                <th>HT</th>
                <th>TVA</th>
                <th>TTC</th>
              </tr>
            </thead>
            <tbody>
              @for (row of data.sales; track row.id) {
                <tr>
                  <td>{{ row.reference }}</td>
                  <td>{{ row.issuedAt.slice(0, 10) }}</td>
                  <td>{{ row.customer }}</td>
                  <td>{{ money(row.ht || '0') }}</td>
                  <td>{{ money(row.vat || '0') }}</td>
                  <td>{{ money(row.ttc || '0') }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6">Aucune facture émise sur cette période.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <h3>Avoirs clients</h3>
        <div class="ui-table" role="region" aria-label="TVA des avoirs" tabindex="0">
          <table>
            <thead>
              <tr>
                <th>Avoir</th>
                <th>Date</th>
                <th>TVA annulée</th>
              </tr>
            </thead>
            <tbody>
              @for (row of data.creditNotes; track row.id) {
                <tr>
                  <td>{{ row.reference }}</td>
                  <td>{{ row.issuedAt.slice(0, 10) }}</td>
                  <td>{{ money(row.vat || '0') }}</td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="3">Aucun avoir émis sur cette période.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <h3>Factures fournisseurs</h3>
        <div class="ui-table" role="region" aria-label="TVA des achats" tabindex="0">
          <table>
            <thead>
              <tr>
                <th>Facture</th>
                <th>Date</th>
                <th>Fournisseur et NINEA</th>
                <th>HT</th>
                <th>TVA</th>
                <th>TTC</th>
                <th>Déduction</th>
              </tr>
            </thead>
            <tbody>
              @for (row of data.purchases; track row.id) {
                <tr>
                  <td>{{ row.reference }}</td>
                  <td>{{ row.issuedAt.slice(0, 10) }}</td>
                  <td>{{ row.supplier }} · {{ row.supplierTaxId || 'NINEA absent' }}</td>
                  <td>{{ row.ht === null ? 'Non renseigné' : money(row.ht || '0') }}</td>
                  <td>{{ row.vat === null ? 'Non renseignée' : money(row.vat) }}</td>
                  <td>{{ row.ttc === null ? 'Non renseigné' : money(row.ttc || '0') }}</td>
                  <td>
                    <span [class.monthly-vat-eligible]="row.deductible" class="monthly-vat-status">{{
                      row.deductible ? 'Incluse' : 'Exclue'
                    }}</span>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">Aucune facture fournisseur sur cette période.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="muted">Les archives historiques sans détail fiscal sont exclues de la TVA déductible.</p>
      }
    </section>
  `,
})
export class MonthlyVatPage {
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly month = signal(new Date().toISOString().slice(0, 7));
  readonly loading = signal(false);
  readonly error = signal('');
  readonly statement = signal<VatStatement | null>(null);
  readonly money = formatMoney;

  constructor() {
    this.load();
  }

  selectMonth(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return;
    this.month.set(value);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set('');
    this.http
      .get<VatStatement>(apiPath('/accounting/vat/monthly'), { params: { month: this.month() } })
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (value) => this.statement.set(value),
        error: (error: unknown) => {
          this.statement.set(null);
          this.error.set(errorMessage(error));
        },
      });
  }
}
