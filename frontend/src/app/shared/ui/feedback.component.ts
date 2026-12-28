import { ChangeDetectionStrategy, Component, effect, inject, input, untracked } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-feedback',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message()) {
      <p
        class="ui-feedback"
        [class.ui-error]="kind() === 'error'"
        [class.ui-success]="kind() === 'success'"
        [attr.aria-hidden]="kind() === 'info' ? null : true"
        [attr.role]="kind() === 'info' ? 'status' : null"
      >
        {{ message() }}
      </p>
    }
  `,
  // La bulle annonce déjà le succès : l’écrire aussi dans la page déplacerait les boutons.
  // Dans une fenêtre, la bulle est masquée : le message y reste.
  styles: `
    :host:has(.ui-success) {
      display: none;
    }
    :host-context(dialog):has(.ui-success) {
      display: block;
    }
  `,
})
export class FeedbackComponent {
  readonly message = input.required<string>();
  readonly kind = input<'error' | 'success' | 'info'>('info');
  private readonly toasts = inject(ToastService);

  constructor() {
    effect(() => {
      const message = this.message();
      const kind = this.kind();
      // Un simple « Chargement… » reste dans la page : une bulle cacherait les boutons.
      if (message && kind !== 'info') untracked(() => this.toasts.show(kind, message));
    });
  }
}
