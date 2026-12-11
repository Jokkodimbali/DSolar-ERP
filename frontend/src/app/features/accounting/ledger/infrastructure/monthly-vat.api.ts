import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { apiPath } from '../../../../core/api/api-contract';
import { parseVatStatement, type VatPaymentInput } from '../domain/monthly-vat.contract';
import { expectDocument, type DocumentFormat } from './document-type';

@Injectable({ providedIn: 'root' })
export class MonthlyVatApi {
  private readonly http = inject(HttpClient);
  private readonly base = apiPath('/accounting/vat');

  statement(month: string) {
    return this.http
      .get<unknown>(this.base + '/monthly', { params: { month } })
      .pipe(map((value) => parseVatStatement(value, month)));
  }

  export(month: string, format: DocumentFormat) {
    return this.http
      .get(`${this.base}/monthly/export/${format}`, { params: { month }, responseType: 'blob' })
      .pipe(map((blob) => expectDocument(blob, format)));
  }

  pay(input: VatPaymentInput) {
    return this.http.post<unknown>(this.base + '/payments', input);
  }
}
