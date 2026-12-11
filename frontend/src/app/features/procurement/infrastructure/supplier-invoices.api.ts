import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { from, map, switchMap } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import type { PaymentMethod } from '../../sales/domain/payment.contract';
import { supplierId } from '../domain/supplier.contract';
import {
  parseSupplierInvoice,
  parseSupplierInvoicePage,
  supplierInvoiceId,
  verifySupplierInvoicePdf,
  type SupplierInvoice,
} from '../domain/supplier-invoice.contract';

export interface SupplierInvoiceUpload {
  reference: string;
  issuedAt: string;
  amount: string;
  amountHt: string;
  taxAmount: string;
  taxDeductible: boolean;
  file: File;
}

export interface SupplierPaymentInput {
  amount: string;
  method: PaymentMethod;
  sessionId?: string;
  reference?: string;
  operationKey: string;
}

@Injectable({ providedIn: 'root' })
export class SupplierInvoicesApi {
  private readonly http = inject(HttpClient);

  list(supplier: string, page: number) {
    const id = supplierId(supplier);
    return this.http
      .get<unknown>(this.path(id), { params: { page, limit: 10 } })
      .pipe(map((value) => parseSupplierInvoicePage(value, id)));
  }

  upload(supplier: string, input: SupplierInvoiceUpload) {
    const id = supplierId(supplier);
    const form = new FormData();
    form.append('reference', input.reference);
    form.append('issuedAt', input.issuedAt);
    if (input.amount) form.append('amount', input.amount);
    form.append('amountHt', input.amountHt);
    form.append('taxAmount', input.taxAmount);
    form.append('taxDeductible', String(input.taxDeductible));
    form.append('file', input.file, input.file.name);
    return this.http.post<unknown>(this.path(id), form).pipe(map((value) => parseSupplierInvoice(value, id)));
  }

  pay(supplier: string, invoice: string, input: SupplierPaymentInput) {
    return this.http.post<unknown>(this.payments(supplier, invoice), input);
  }

  reversePayment(supplier: string, invoice: string, payment: string, reason: string) {
    return this.http.post<unknown>(
      `${this.payments(supplier, invoice)}/${supplierInvoiceId(payment)}/reversal`,
      { reason },
    );
  }

  private payments(supplier: string, invoice: string): string {
    return `${this.path(supplierId(supplier))}/${supplierInvoiceId(invoice)}/payments`;
  }

  download(supplier: string, invoice: SupplierInvoice) {
    return this.fetchPdf(supplier, invoice, 'download');
  }

  preview(supplier: string, invoice: SupplierInvoice) {
    return this.fetchPdf(supplier, invoice, 'preview');
  }

  private fetchPdf(supplier: string, invoice: SupplierInvoice, action: 'download' | 'preview') {
    const id = supplierId(supplier);
    const invoiceId = supplierInvoiceId(invoice.id);
    return this.http
      .get(`${this.path(id)}/${invoiceId}/${action}`, { responseType: 'blob' })
      .pipe(switchMap((blob) => from(verifySupplierInvoicePdf(blob, invoice))));
  }

  private path(id: string): string {
    return apiPath(`/suppliers/${id}/invoices`);
  }
}
