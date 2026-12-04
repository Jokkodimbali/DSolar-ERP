import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { documentFilename, type SalesDocument } from '../domain/sales-document.contract';
import { SalesDocumentsApi } from '../infrastructure/sales-documents.api';

@Component({
  selector: 'app-sales-whatsapp-share-button',
  imports: [FeedbackComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="secondary whatsapp-share-button"
      [class.table-action]="compact()"
      [class.table-action--success]="compact()"
      [class.table-action--icon]="compact()"
      [disabled]="busy() || !session.can('sales.read')"
      [attr.title]="shareHint()"
      [attr.aria-label]="
        compact() ? (busy() ? 'Préparation du devis pour WhatsApp' : 'Partager le devis par WhatsApp') : null
      "
      (click)="share()"
    >
      <app-ui-icon name="message" />
      @if (!compact()) {
        {{ busy() ? 'Préparation du devis…' : 'Ouvrir WhatsApp' }}
      }
    </button>
    @if (notice()) {
      <p class="whatsapp-share-note" [class.sr-only]="compact()" role="status">{{ notice() }}</p>
    }
    <app-feedback [message]="error()" kind="error" />
  `,
})
export class SalesWhatsAppShareButtonComponent {
  readonly document = input.required<SalesDocument>();
  readonly recipientName = input('');
  readonly recipientPhone = input<string | null>(null);
  readonly reference = input('');
  readonly total = input('');
  readonly companyName = input('');
  readonly compact = input(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly session = inject(SessionService);
  private readonly api = inject(SalesDocumentsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly dom = inject(DOCUMENT);

  shareHint(): string {
    return 'Ouvrir la conversation WhatsApp avec un message préparé, puis joindre le PDF téléchargé.';
  }

  share(): void {
    if (this.busy() || !this.session.can('sales.read')) return;
    const chatWindow = this.openWhatsAppChat();
    if (!chatWindow) {
      this.error.set('Le navigateur a bloqué WhatsApp. Autorisez les fenêtres surgissantes puis réessayez.');
      return;
    }

    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    const document = this.document();
    const sessionVersion = this.session.sessionVersion();
    this.api
      .download(document)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (blob) => {
          if (this.session.sessionVersion() !== sessionVersion || !this.session.can('sales.read')) {
            chatWindow.close();
            this.busy.set(false);
            return;
          }
          const file = new File([blob], documentFilename(document), { type: 'application/pdf' });
          try {
            this.downloadPdf(file);
            const destination = this.whatsappNumber()
              ? 'la conversation du client'
              : 'la sélection du contact';
            this.notice.set(
              'WhatsApp est ouvert sur ' +
                destination +
                ' avec le message prêt. Joignez le PDF téléchargé avant de l’envoyer.',
            );
          } catch {
            this.error.set(
              'WhatsApp est ouvert, mais le PDF n’a pas pu être téléchargé. Téléchargez-le depuis le devis.',
            );
          }
          this.busy.set(false);
        },
        error: (error: unknown) => {
          this.error.set(errorMessage(error));
          this.busy.set(false);
        },
      });
  }

  private openWhatsAppChat(): Window | null {
    const view = this.dom.defaultView;
    if (!view) return null;
    const number = this.whatsappNumber();
    const recipient = number ? '/' + number : '';
    const url = 'https://wa.me' + recipient + '?text=' + encodeURIComponent(this.shareMessage());
    const chatWindow = view.open('about:blank', '_blank');
    if (!chatWindow) return null;
    try {
      chatWindow.opener = null;
      chatWindow.location.replace(url);
      return chatWindow;
    } catch {
      chatWindow.close();
      return null;
    }
  }

  private whatsappNumber(): string {
    const rawPhone = this.recipientPhone()?.trim() ?? '';
    let number = rawPhone.replace(/\D/g, '');
    if (number.startsWith('00')) number = number.slice(2);
    else if (!rawPhone.startsWith('+') && number.length === 9) number = '221' + number;
    return /^[1-9]\d{7,14}$/.test(number) ? number : '';
  }

  private shareMessage(): string {
    const name = this.recipientName().trim();
    const greeting = name ? 'Bonjour ' + name + ',' : 'Bonjour,';
    const reference = this.reference().trim();
    const subject = reference ? 'notre devis pro forma ' + reference : 'notre devis pro forma';
    const total = this.total().trim();
    const amount = /^\d{1,16}(?:\.\d{1,2})?$/.test(total) ? formatMoney(total) : '';
    const company = this.companyName().trim() || 'L’équipe commerciale';
    return [
      greeting,
      '',
      'Veuillez trouver ci-joint ' + subject + '.',
      ...(amount ? ['Montant total TTC : ' + amount + '.'] : []),
      '',
      'Merci d’en prendre connaissance et de nous confirmer votre accord ou de nous transmettre vos questions.',
      '',
      'Cordialement,',
      company,
    ].join('\n');
  }

  private downloadPdf(file: File): void {
    const view = this.dom.defaultView;
    if (!view) throw new Error('Navigateur indisponible.');
    const url = view.URL.createObjectURL(file);
    const anchor = this.dom.createElement('a');
    try {
      anchor.href = url;
      anchor.download = file.name;
      this.dom.body.appendChild(anchor);
      anchor.click();
    } finally {
      anchor.remove();
      view.setTimeout(() => view.URL.revokeObjectURL(url), 60_000);
    }
  }
}
