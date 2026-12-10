import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UiIconComponent } from '../../../../shared/ui/ui-icon.component';
import { SessionService } from '../../../auth/application/session.service';

@Component({
  selector: 'app-accounting-section',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="accounting-workspace">
      <header class="accounting-masthead">
        <div class="accounting-masthead-top">
          <div class="accounting-identity">
            <span class="accounting-brand-mark"><app-ui-icon name="layers" /></span>
            <div>
              <p class="accounting-overline">ESPACE FINANCIER</p>
              <h1>Comptabilité</h1>
              <p class="accounting-tagline">Écritures, états financiers et suivi des opérations</p>
            </div>
          </div>
          <div class="accounting-masthead-note">
            <span class="accounting-masthead-note-mark"><app-ui-icon name="trend" /></span>
            <span>Une lecture claire<br />de vos comptes</span>
          </div>
        </div>
        <nav class="accounting-navigation" aria-label="Navigation comptable">
          @if (session.can('users.manage')) {
            <a
              routerLink="/comptabilite"
              routerLinkActive="is-active"
              [routerLinkActiveOptions]="{ exact: true }"
              ariaCurrentWhenActive="page"
            >
              <app-ui-icon name="dashboard" /> Vue d’ensemble
            </a>
            <a routerLink="/comptabilite/tva" routerLinkActive="is-active" ariaCurrentWhenActive="page">
              <app-ui-icon name="calendar" /> TVA mensuelle
            </a>
          }
          <a
            routerLink="/comptabilite/tresorerie"
            routerLinkActive="is-active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
          >
            <app-ui-icon name="wallet" /> Trésorerie
          </a>
          <a
            routerLink="/comptabilite/depenses"
            routerLinkActive="is-active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
          >
            <app-ui-icon name="cart" /> Dépenses
          </a>
          <span class="accounting-navigation-status" role="status">
            <app-ui-icon name="refresh" /> Gestion automatique
          </span>
        </nav>
      </header>
      <router-outlet />
    </div>
  `,
})
export class AccountingSection {
  readonly session = inject(SessionService);
}
