import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ToastService } from './toast.service';

@Component({
  selector: 'app-toast-outlet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #outlet
      class="toast-outlet"
      popover="manual"
      role="region"
      aria-label="Notifications de l’application"
    >
      @if (stockAlerts().length) {
        <section class="stock-toast-stack" aria-label="Alertes de stock">
          <div class="stock-toast-stack__heading">
            <span class="stock-toast-stack__count" aria-hidden="true">{{ stockAlerts().length }}</span>
            <strong
              >{{ stockAlerts().length }} alerte{{ stockAlerts().length > 1 ? 's' : '' }} de stock</strong
            >
            <button
              type="button"
              class="stock-toast-stack__toggle"
              [attr.aria-expanded]="stockAlertsExpanded()"
              aria-controls="stock-toast-list"
              (click)="stockAlertsExpanded.set(!stockAlertsExpanded())"
            >
              {{ stockAlertsExpanded() ? 'Réduire' : 'Voir' }}
            </button>
            <button type="button" class="stock-toast-stack__clear" (click)="closeAllStockAlerts()">
              Tout fermer
            </button>
          </div>
          <div id="stock-toast-list" class="stock-toast-stack__list" [hidden]="!stockAlertsExpanded()">
            @for (toast of stockAlerts(); track toast.id) {
              <div class="stock-toast-stack__item">
                <p>{{ toast.message }}</p>
                <button
                  type="button"
                  [attr.aria-label]="'Fermer l’alerte : ' + toast.message"
                  (click)="closeStockAlert(toast.id)"
                >
                  ×
                </button>
              </div>
            }
          </div>
        </section>
      }
      @for (toast of otherToasts(); track toast.id) {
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
      inset: auto 16px calc(16px + env(safe-area-inset-bottom)) auto;
      margin: 0;
      padding: 0;
      border: 0;
      background: none;
      justify-items: end;
      max-height: calc(100vh - 96px);
      overflow-y: auto;
      display: grid;
      gap: 10px;
      width: min(420px, calc(100vw - 32px));
      pointer-events: none;
    }
    .app-toast {
      width: 100%;
    }
    :host-context(body:has(dialog[open])) .stock-toast-stack {
      display: none;
    }
    .stock-toast-stack {
      position: relative;
      max-width: 100%;
      min-width: 0;
      border: 1px solid #c9ded4;
      border-left: 4px solid #ba7e29;
      border-radius: 12px;
      background: #fff;
      box-shadow: 0 10px 26px #102c2726;
      pointer-events: auto;
    }
    .stock-toast-stack__heading {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      min-height: 54px;
      padding: 9px 10px;
    }
    .stock-toast-stack__heading strong {
      flex: 1;
      min-width: 100px;
      font-size: 0.9rem;
    }
    .stock-toast-stack__count {
      display: grid;
      flex: 0 0 28px;
      height: 28px;
      place-items: center;
      border-radius: 50%;
      background: #fff3da;
      color: #76501c;
      font-weight: 800;
    }
    .stock-toast-stack__heading button,
    .stock-toast-stack__item button {
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: #24534b;
      cursor: pointer;
      font: inherit;
      font-size: 0.82rem;
      font-weight: 700;
      padding: 6px;
    }
    .stock-toast-stack__heading button:hover,
    .stock-toast-stack__heading button:focus-visible,
    .stock-toast-stack__item button:hover,
    .stock-toast-stack__item button:focus-visible {
      background: #edf4f0;
    }
    .stock-toast-stack__heading .stock-toast-stack__clear {
      color: #9d3440;
    }
    .stock-toast-stack__list {
      display: grid;
      max-height: min(45vh, 340px);
      overflow-y: auto;
      border-top: 1px solid #e5ece8;
    }
    .stock-toast-stack__list[hidden] {
      display: none;
    }
    .stock-toast-stack__item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 9px 12px;
      border-bottom: 1px solid #edf1ee;
    }
    .stock-toast-stack__item:last-child {
      border-bottom: 0;
    }
    .stock-toast-stack__item p {
      flex: 1;
      min-width: 0;
      margin: 0;
      overflow-wrap: anywhere;
      font-size: 0.86rem;
    }
    .stock-toast-stack__item button {
      font-size: 1.2rem;
      line-height: 1;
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
        /* Au-dessus de la barre de navigation du téléphone. */
        bottom: calc(76px + env(safe-area-inset-bottom));
        width: calc(100vw - 16px);
      }
      /* Sur téléphone, le message ne cache pas les boutons de la fenêtre ouverte. */
      :host-context(body:has(dialog[open])) .toast-outlet {
        inset: 8px 8px auto;
      }
    }
  `,
})
export class ToastOutletComponent {
  readonly toasts = inject(ToastService);
  private readonly outlet = viewChild.required<ElementRef<HTMLElement>>('outlet');

  constructor() {
    inject(Router)
      .events.pipe(
        filter((event): event is NavigationStart => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.toasts.dismissErrors());
    // Une fenêtre modale recouvre le reste de la page : chaque nouveau message repasse au-dessus d’elle.
    effect(() => {
      const outlet = this.outlet().nativeElement;
      if (this.otherToasts().length && outlet.matches('[popover]:popover-open')) outlet.hidePopover();
      if (!outlet.matches('[popover]:popover-open')) outlet.showPopover();
    });
  }
  readonly stockAlertsExpanded = signal(false);
  readonly stockAlerts = computed(() =>
    this.toasts.items().filter((item) => item.persistent && item.dedupeKey?.startsWith('stock-alert:')),
  );
  readonly otherToasts = computed(() =>
    this.toasts.items().filter((item) => !item.persistent || !item.dedupeKey?.startsWith('stock-alert:')),
  );

  closeAllStockAlerts(): void {
    this.toasts.dismissStockAlerts();
    this.stockAlertsExpanded.set(false);
  }

  closeStockAlert(id: number): void {
    this.toasts.dismiss(id);
    if (!this.stockAlerts().length) this.stockAlertsExpanded.set(false);
  }
}
