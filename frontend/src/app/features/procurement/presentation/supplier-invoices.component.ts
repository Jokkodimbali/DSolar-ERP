import { DOCUMENT } from '@angular/common';
import { ApplicationDatePipe } from '../../../shared/ui/application-date.pipe';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
  type OnInit,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { ReactiveFormsModule, FormControl, FormGroup, Validators } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { PaginationComponent } from '../../../shared/ui/pagination.component';
import { ModalComponent } from '../../../shared/ui/modal.component';
import { SessionService } from '../../auth/application/session.service';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { SupplierInvoicesApi } from '../infrastructure/supplier-invoices.api';
import { SupplierInvoicePaymentsComponent } from './supplier-invoice-payments.component';
import {
  supplierInvoiceFilename,
  type SupplierInvoice,
  type SupplierInvoicePage,
} from '../domain/supplier-invoice.contract';
import { PluralPipe } from '../../../shared/ui/plural.pipe';

const MAX_PDF_BYTES = 8 * 1024 * 1024;

function localDate(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-supplier-invoices',
  imports: [
    PluralPipe,
    ApplicationDatePipe,
    ReactiveFormsModule,
    FeedbackComponent,
    UiIconComponent,
    PaginationComponent,
    ModalComponent,
    SupplierInvoicePaymentsComponent,
  ],
  templateUrl: './supplier-invoices.component.html',
  styleUrl: './supplier-invoices.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SupplierInvoicesComponent implements OnInit {
  readonly supplierId = input.required<string>();
  readonly previewLatestOnOpen = input(false);
  private readonly api = inject(SupplierInvoicesApi);
  private readonly destroy = inject(DestroyRef);
  private readonly dom = inject(DOCUMENT);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly session = inject(SessionService);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly downloading = signal<string | null>(null);
  readonly previewing = signal<string | null>(null);
  readonly previewInvoice = signal<SupplierInvoice | null>(null);
  readonly previewUrl = signal<SafeResourceUrl | null>(null);
  readonly previewError = signal('');
  readonly error = signal('');
  readonly success = signal('');
  readonly selectedFile = signal<File | null>(null);
  readonly checkingFile = signal(false);
  readonly data = signal<SupplierInvoicePage | null>(null);
  readonly money = formatMoney;
  readonly settlingId = signal<string | null>(null);
  readonly settling = computed(
    () => this.data()?.items.find((item) => item.id === this.settlingId()) ?? null,
  );
  private fileCheckVersion = 0;
  private previewRequestVersion = 0;
  private previewObjectUrl = '';
  private latestPreviewHandled = false;

  constructor() {
    this.destroy.onDestroy(() => {
      this.previewRequestVersion++;
      this.releasePreviewUrl();
    });
  }

  readonly form = new FormGroup({
    reference: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    issuedAt: new FormControl(localDate(), { nonNullable: true, validators: [Validators.required] }),
    amount: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^(?=.*[1-9])\d{1,16}(?:[.,]\d{1,2})?$/)],
    }),
    amountHt: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^(?=.*[1-9])\d{1,16}(?:[.,]\d{1,2})?$/)],
    }),
    taxAmount: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\d{1,16}(?:[.,]\d{1,2})?$/)],
    }),
    taxDeductible: new FormControl(false, { nonNullable: true }),
  });

  ngOnInit(): void {
    this.load(1);
  }

  chooseFile(input: HTMLInputElement): void {
    const version = ++this.fileCheckVersion;
    const file = input.files?.item(0) ?? null;
    this.selectedFile.set(null);
    this.checkingFile.set(false);
    this.error.set('');
    if (!file) return;
    if (file.size < 14) {
      this.error.set('Le fichier sélectionné est trop court pour constituer une facture PDF.');
      input.value = '';
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      this.error.set('Le PDF ne doit pas dépasser 8 Mo.');
      input.value = '';
      return;
    }
    if (file.type && file.type.toLowerCase() !== 'application/pdf') {
      this.error.set('Sélectionnez un document PDF.');
      input.value = '';
      return;
    }
    this.checkingFile.set(true);
    void Promise.all([file.slice(0, 8).text(), file.slice(Math.max(0, file.size - 2048)).text()])
      .then(([header, trailer]) => {
        if (version !== this.fileCheckVersion) return;
        this.checkingFile.set(false);
        if (!/^%PDF-[12]\.\d$/.test(header) || !trailer.includes('%%EOF')) {
          this.error.set('Le fichier sélectionné ne contient pas un PDF valide.');
          input.value = '';
          return;
        }
        this.selectedFile.set(file);
      })
      .catch(() => {
        if (version !== this.fileCheckVersion) return;
        this.checkingFile.set(false);
        this.error.set('Impossible de lire le fichier PDF sélectionné.');
        input.value = '';
      });
  }

  load(page = this.data()?.page ?? 1, clearError = true): void {
    if (this.loading() || this.busy() || !this.session.can('users.manage') || page < 1) return;
    this.loading.set(true);
    if (clearError) this.error.set('');
    this.api
      .list(this.supplierId(), page)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (result) => {
          this.data.set(result);
          if (this.latestPreviewHandled || !this.previewLatestOnOpen()) return;
          this.latestPreviewHandled = true;
          const latest = result.items[0];
          if (latest) {
            this.preview(latest);
          } else {
            this.success.set(
              'Aucune facture fournisseur n’est encore archivée. Vous pouvez ajouter son PDF dans ce formulaire.',
            );
          }
        },
        error: (error: unknown) => {
          this.data.set(null);
          this.error.set(errorMessage(error));
        },
      });
  }

  upload(): void {
    if (!this.session.can('users.manage') || this.busy() || this.loading()) return;
    this.form.markAllAsTouched();
    const file = this.selectedFile();
    if (this.form.invalid || !file) {
      if (!file) this.error.set('Choisissez le PDF original de la facture fournisseur.');
      else this.error.set('Complétez les champs obligatoires avant d’enregistrer la facture.');
      return;
    }
    const { reference, issuedAt, amount, amountHt, taxAmount, taxDeductible } = this.form.getRawValue();
    const cents = (value: string) => {
      const [whole = '0', fraction = ''] = value.replace(',', '.').split('.');
      return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    };
    if (cents(amount) !== cents(amountHt) + cents(taxAmount)) {
      this.error.set('Le montant TTC doit être égal au montant HT plus la TVA.');
      return;
    }
    this.error.set('');
    this.success.set('');
    this.busy.set(true);
    this.api
      .upload(this.supplierId(), {
        reference: reference.trim(),
        issuedAt,
        amount: amount.trim().replace(',', '.'),
        amountHt: amountHt.trim().replace(',', '.'),
        taxAmount: taxAmount.trim().replace(',', '.'),
        taxDeductible,
        file,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.form.reset({
            reference: '',
            issuedAt: localDate(),
            amount: '',
            amountHt: '',
            taxAmount: '',
            taxDeductible: false,
          });
          this.selectedFile.set(null);
          this.checkingFile.set(false);
          const input = this.fileInput();
          if (input) input.nativeElement.value = '';
          this.success.set('Facture archivée. Le PDF original est conservé dans l’historique fournisseur.');
          this.load(1);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.error.set(errorMessage(error));
          this.load(1, false);
        },
      });
  }

  download(invoice: SupplierInvoice): void {
    if (!this.session.can('users.manage') || this.busy() || this.downloading()) return;
    const sessionVersion = this.session.sessionVersion();
    this.error.set('');
    this.downloading.set(invoice.id);
    this.api
      .download(this.supplierId(), invoice)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.downloading.set(null)),
      )
      .subscribe({
        next: (blob) => {
          if (this.session.sessionVersion() !== sessionVersion || !this.session.can('users.manage')) return;
          let url = '';
          let anchor: HTMLAnchorElement | null = null;
          try {
            // Certains navigateurs ouvrent les blobs application/pdf dans leur lecteur
            // malgré l’attribut download. Le type générique force ici l’enregistrement.
            const downloadBlob = new Blob([blob], { type: 'application/octet-stream' });
            url = URL.createObjectURL(downloadBlob);
            anchor = this.dom.createElement('a');
            anchor.href = url;
            anchor.download = supplierInvoiceFilename(invoice);
            this.dom.body.appendChild(anchor);
            anchor.click();
            this.success.set(`Téléchargement vérifié : ${invoice.reference}.`);
          } catch {
            this.error.set('Impossible d’enregistrer le PDF téléchargé.');
          } finally {
            anchor?.remove();
            if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  preview(invoice: SupplierInvoice): void {
    if (!this.session.can('users.manage') || this.busy() || this.downloading() || this.previewing()) return;
    const requestVersion = ++this.previewRequestVersion;
    const sessionVersion = this.session.sessionVersion();
    this.releasePreviewUrl();
    this.previewInvoice.set(invoice);
    this.previewError.set('');
    this.previewing.set(invoice.id);
    this.api
      .preview(this.supplierId(), invoice)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (this.previewRequestVersion === requestVersion) this.previewing.set(null);
        }),
      )
      .subscribe({
        next: (blob) => {
          if (this.previewRequestVersion !== requestVersion) return;
          if (this.session.sessionVersion() !== sessionVersion || !this.session.can('users.manage')) {
            this.closePreview();
            return;
          }
          try {
            this.previewObjectUrl = URL.createObjectURL(blob);
            this.previewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.previewObjectUrl));
          } catch {
            this.previewError.set(
              'Impossible d’ouvrir l’aperçu de cette facture. Téléchargez le PDF pour le consulter.',
            );
          }
        },
        error: (error: unknown) => {
          if (this.previewRequestVersion === requestVersion) this.previewError.set(errorMessage(error));
        },
      });
  }

  closePreview(): void {
    this.previewRequestVersion++;
    this.previewing.set(null);
    this.previewInvoice.set(null);
    this.previewError.set('');
    this.releasePreviewUrl();
  }

  private releasePreviewUrl(): void {
    this.previewUrl.set(null);
    if (this.previewObjectUrl) URL.revokeObjectURL(this.previewObjectUrl);
    this.previewObjectUrl = '';
  }

  formatBytes(sizeBytes: number): string {
    return sizeBytes < 1024 * 1024
      ? `${Math.ceil(sizeBytes / 1024)} Ko`
      : `${(sizeBytes / (1024 * 1024)).toFixed(1)} Mo`;
  }
}
