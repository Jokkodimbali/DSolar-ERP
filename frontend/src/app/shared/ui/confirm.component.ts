import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ModalComponent } from './modal.component';

@Component({
  selector: 'app-confirm',
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [label]="heading()" (closed)="cancelled.emit()">
      <section class="panel ui-confirm" [attr.aria-label]="heading()">
        <h2>{{ heading() }}</h2>
        <p class="muted">{{ description() }}</p>
        <div class="ui-actions">
          <button type="button" class="primary" [disabled]="busy()" (click)="confirmed.emit()">
            {{ confirmLabel() }}
          </button>
          <button type="button" class="secondary" [disabled]="busy()" (click)="cancelled.emit()">
            Annuler
          </button>
        </div>
      </section>
    </app-modal>
  `,
})
export class ConfirmComponent {
  readonly heading = input.required<string>();
  readonly description = input.required<string>();
  readonly confirmLabel = input('Confirmer');
  readonly busy = input(false);
  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
}
