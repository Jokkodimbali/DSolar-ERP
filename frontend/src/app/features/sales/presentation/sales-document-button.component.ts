import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { documentFilename, type SalesDocument } from '../domain/sales-document.contract';
import { SalesDocumentsApi } from '../infrastructure/sales-documents.api';

@Component({
  selector: 'app-sales-document-button',
  imports: [FeedbackComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="secondary"
      [class.action-print]="print()"
      [class.table-action]="compact()"
      [class.table-action--view]="compact()"
      [class.table-action--icon]="compact()"
      [attr.title]="compact() ? (busy() ? 'Préparation du document' : label()) : null"
      [attr.aria-label]="compact() ? (busy() ? 'Préparation du document' : label()) : null"
      [disabled]="busy() || disabled() || !session.can('sales.read')"
      (click)="run()"
    >
      <app-ui-icon [name]="print() ? 'print' : 'download'" /> {{ busy() ? 'Préparation…' : label() }}
    </button>
    <app-feedback [message]="error()" kind="error" />
  `,
})
export class SalesDocumentButtonComponent {
  readonly document = input.required<SalesDocument>();
  readonly label = input('Télécharger le PDF');
  readonly compact = input(false);
  /** Ouvre la boîte d’impression au lieu d’enregistrer le fichier. */
  readonly print = input(false);
  readonly disabled = input(false);
  readonly session = inject(SessionService);
  readonly busy = signal(false);
  readonly error = signal('');
  private readonly api = inject(SalesDocumentsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly dom = inject(DOCUMENT);

  run(): void {
    if (this.disabled() || this.busy() || !this.session.can('sales.read')) return;
    const document = this.document();
    const version = this.session.sessionVersion();
    this.error.set('');
    this.busy.set(true);
    this.api
      .download(document)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (blob) => {
          if (this.session.sessionVersion() !== version || !this.session.can('sales.read')) return;
          if (this.print()) {
            this.printBlob(blob);
            return;
          }
          try {
            const url = URL.createObjectURL(blob);
            const anchor = this.dom.createElement('a');
            try {
              anchor.href = url;
              anchor.download = documentFilename(document);
              this.dom.body.appendChild(anchor);
              anchor.click();
            } finally {
              anchor.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
          } catch {
            this.error.set('Impossible d’enregistrer le document.');
          }
        },
        error: (error: unknown) => this.error.set(errorMessage(error)),
      });
  }

  /** Le PDF est chargé dans un cadre invisible : seule la boîte d’impression apparaît. */
  private printBlob(blob: Blob): void {
    this.dom.getElementById('impression-document')?.remove();
    const frame = this.dom.createElement('iframe');
    frame.id = 'impression-document';
    frame.title = 'Impression du document';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
    const url = URL.createObjectURL(blob);
    frame.onload = () => {
      // L’URL reste valide tant que la boîte d’impression peut la relire.
      setTimeout(() => URL.revokeObjectURL(url), 300_000);
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        this.error.set('Impression impossible ici : téléchargez le PDF puis imprimez-le.');
      }
    };
    frame.src = url;
    this.dom.body.appendChild(frame);
  }
}
