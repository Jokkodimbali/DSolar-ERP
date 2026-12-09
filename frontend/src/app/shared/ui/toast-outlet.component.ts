import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-toast-outlet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="toast-outlet" aria-label="Notifications de l’application">
      @for (toast of toasts.items(); track toast.id) {
        <div
          class="app-toast"
          [class.app-toast--error]="toast.kind === 'error'"
          [class.app-toast--success]="toast.kind === 'success'"
          [class.app-toast--persistent]="toast.persistent"
          [attr.role]="toast.kind === 'error' ? 'alert' : 'status'"
        >
          <span class="app-toast__mark" aria-hidden="true">{{
            toast.kind === 'error' ? '!' : toast.kind === 'success' ? '✓' : 'i'
          }}</span>
          <p>{{ toast.message }}</p>
          <button
            type="button"
            [attr.aria-label]="
              (toast.persistent ? 'Fermer l’alerte : ' : 'Fermer la notification : ') + toast.message
            "
            (click)="toasts.dismiss(toast.id)"
          >
            ×
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .toast-outlet {
      position: fixed;
      z-index: 2500;
      top: calc(12px + env(safe-area-inset-top));
      right: 16px;
      max-height: calc(100vh - 24px - env(safe-area-inset-top));
      overflow-y: auto;
      display: grid;
      gap: 10px;
      width: min(420px, calc(100vw - 32px));
      pointer-events: none;
    }
    .app-toast {
      display: flex;
      align-items: start;
      gap: 12px;
      padding: 13px 14px;
      border: 1px solid #cddbd4;
      border-left: 4px solid #147d62;
      border-radius: 12px;
      background: #fff;
      color: #17343c;
      box-shadow: 0 12px 36px #102c2730;
      pointer-events: auto;
    }
    .app-toast--error {
      border-left-color: #c53142;
    }
    .app-toast--persistent {
      border-left-width: 6px;
      box-shadow: 0 14px 40px #102c2740;
    }
    .app-toast__mark {
      display: grid;
      flex: 0 0 24px;
      height: 24px;
      place-items: center;
      border-radius: 50%;
      background: #e5f3ed;
      color: #147d62;
      font-weight: 800;
    }
    .app-toast--error .app-toast__mark {
      background: #fbe9eb;
      color: #b42335;
    }
    .app-toast p {
      flex: 1;
      min-width: 0;
      margin: 1px 0 0;
      overflow-wrap: anywhere;
      font-size: 0.92rem;
      line-height: 1.45;
    }
    .app-toast button {
      flex: 0 0 28px;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-size: 1.3rem;
      line-height: 1;
    }
    .app-toast button:hover,
    .app-toast button:focus-visible {
      background: #edf4f0;
      outline-offset: 2px;
    }
    @media (max-width: 600px) {
      .toast-outlet {
        right: 8px;
        width: calc(100vw - 16px);
      }
    }
  `,
})
export class ToastOutletComponent {
  readonly toasts = inject(ToastService);
}
