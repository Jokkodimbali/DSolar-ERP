import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { errorMessage } from '../../../core/api/http-error';
import { FeedbackComponent } from '../../../shared/ui/feedback.component';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';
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
      [disabled]="busy() || !session.can('sales.read')"
      [attr.title]="shareHint()"
      (click)="share()"
    >
      <app-ui-icon name="message" />
      {{ busy() ? 'Préparation du devis…' : 'Envoyer par WhatsApp' }}
    </button>
    @if (notice()) {
      <p class="whatsapp-share-note" role="status">{{ notice() }}</p>
    }
    <app-feedback [message]="error()" kind="error" />
  `,
})
export class SalesWhatsAppShareButtonComponent {
  readonly document = input.required<SalesDocument>();
  readonly recipientName = input('');
  readonly recipientPhone = input<string | null>(null);
  readonly reference = input('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly session = inject(SessionService);
  private readonly api = inject(SalesDocumentsApi);
  private readonly destroy = inject(DestroyRef);
  private readonly dom = inject(DOCUMENT);

  shareHint(): string {
    return this.supportsFileShare()
      ? 'Partager le PDF avec WhatsApp ou une autre application.'
      : 'Ouvrir WhatsApp et télécharger le PDF pour le joindre à la conversation.';
  }

  share(): void {
    if (this.busy() || !this.session.can('sales.read')) return;
    const chatWindow = this.supportsFileShare() ? null : this.openWhatsAppChat();
    if (!this.supportsFileShare() && !chatWindow) {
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
            chatWindow?.close();
            this.busy.set(false);
            return;
          }
          void this.sharePdf(blob, chatWindow);
        },
        error: (error: unknown) => {
          chatWindow?.close();
          this.error.set(errorMessage(error));
          this.busy.set(false);
        },
      });
  }

  private async sharePdf(blob: Blob, chatWindow: Window | null): Promise<void> {
    const file = new File([blob], documentFilename(this.document()), { type: 'application/pdf' });
    const navigator = this.dom.defaultView?.navigator;
    if (navigator?.share && navigator.canShare?.({ files: [file] })) {
      chatWindow?.close();
      try {
        await navigator.share({
          files: [file],
          title: this.shareTitle(),
          text: this.shareMessage(true),
        });
        this.notice.set('Partage terminé. Vérifiez la conversation WhatsApp avant de quitter la page.');
      } catch (error: unknown) {
        if (!this.isShareCancelled(error)) {
          const fallbackWindow = this.openWhatsAppChat();
          try {
            this.downloadPdf(file);
            this.notice.set(
              fallbackWindow
                ? 'WhatsApp est ouvert. Joignez le PDF téléchargé à la conversation avant de l’envoyer.'
                : 'Le PDF est téléchargé. Ouvrez WhatsApp et joignez-le à la conversation du client.',
            );
          } catch {
            this.error.set(
              'Le partage a échoué et le PDF n’a pas pu être téléchargé. Réessayez depuis le devis.',
            );
          }
        }
      } finally {
        this.busy.set(false);
      }
      return;
    }

    const fallbackWindow = chatWindow ?? this.openWhatsAppChat();
    try {
      this.downloadPdf(file);
      this.notice.set(
        fallbackWindow
          ? 'WhatsApp est ouvert. Joignez le PDF téléchargé à la conversation avant de l’envoyer.'
          : 'Le PDF est téléchargé. Ouvrez WhatsApp et joignez-le à la conversation du client.',
      );
    } catch {
      this.error.set(
        'Le PDF a été récupéré, mais le téléchargement a échoué. Téléchargez-le depuis la liste des devis.',
      );
    }
    this.busy.set(false);
  }

  private supportsFileShare(): boolean {
    const navigator = this.dom.defaultView?.navigator;
    if (!navigator?.share || !navigator.canShare || typeof File === 'undefined') return false;
    try {
      return navigator.canShare({ files: [new File([], 'devis.pdf', { type: 'application/pdf' })] });
    } catch {
      return false;
    }
  }

  private openWhatsAppChat(): Window | null {
    const view = this.dom.defaultView;
    if (!view) return null;
    const number = this.whatsappNumber();
    const url = 'https://wa.me/' + number + '?text=' + encodeURIComponent(this.shareMessage(false));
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

  private shareTitle(): string {
    return 'Devis ' + (this.reference().trim() || 'commercial');
  }

  private shareMessage(asAttachment: boolean): string {
    const name = this.recipientName().trim();
    const greeting = name ? 'Bonjour ' + name + ',' : 'Bonjour,';
    const reference = this.reference().trim();
    const subject = reference ? 'le devis ' + reference : 'votre devis';
    return asAttachment
      ? greeting + ' veuillez trouver en pièce jointe ' + subject + ' au format PDF.'
      : greeting + ' ' + subject + ' est prêt. Le PDF téléchargé peut être joint à ce message.';
  }

  private downloadPdf(file: File): void {
    const view = this.dom.defaultView;
    if (!view) return;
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

  private isShareCancelled(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
  }
}
