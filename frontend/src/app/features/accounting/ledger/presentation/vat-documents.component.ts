import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ApplicationDatePipe } from '../../../../shared/ui/application-date.pipe';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';
import { sumAmounts, type VatStatement } from '../domain/monthly-vat.contract';

/** Pièces qui composent la TVA du mois, avec un total par tableau. */
@Component({
  selector: 'app-vat-documents',
  imports: [ApplicationDatePipe],
  templateUrl: './vat-documents.component.html',
  styleUrl: './vat-sections.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VatDocumentsComponent {
  readonly statement = input.required<VatStatement>();
  readonly money = formatMoney;

  total<T>(rows: T[], amount: (row: T) => string | null): string {
    return formatMoney(sumAmounts(rows.map(amount)));
  }

  readonly ht = (row: { ht: string | null }) => row.ht;
  readonly vat = (row: { vat: string | null }) => row.vat;
  readonly ttc = (row: { ttc: string | null }) => row.ttc;
}
