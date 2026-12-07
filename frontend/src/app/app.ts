import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastOutletComponent } from './shared/ui/toast-outlet.component';
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastOutletComponent],
  template: `
    @if (starting()) {
      <main class="startup" role="status" aria-live="polite">
        <span class="startup__mark" aria-hidden="true">DS</span>
        <span class="startup__spinner" aria-hidden="true"></span>
        <p>Préparation de votre espace…</p>
      </main>
    }
    <router-outlet (activate)="onActivate()" />
    <app-toast-outlet />
  `,
  styles: `
    :host {
      display: contents;
    }
    .startup {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: grid;
      align-content: center;
      justify-items: center;
      gap: 1rem;
      background: #f7f8fa;
      color: #182033;
      font:
        500 0.9rem/1.4 system-ui,
        sans-serif;
    }
    .startup__mark {
      display: grid;
      width: 3.25rem;
      height: 3.25rem;
      place-items: center;
      border-radius: 1rem;
      background: #d4114b;
      color: #fff;
      font-weight: 750;
      letter-spacing: -0.06em;
    }
    .startup__spinner {
      width: 1.25rem;
      height: 1.25rem;
      border: 2px solid #dce2eb;
      border-top-color: #d4114b;
      border-radius: 50%;
      animation: startup-spin 0.75s linear infinite;
    }
    .startup p {
      margin: 0;
      color: #697386;
    }
    @keyframes startup-spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .startup__spinner {
        animation-duration: 2s;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly starting = signal(true);

  onActivate(): void {
    this.starting.set(false);
  }
}
