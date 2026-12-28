import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../../shared/ui/section-tabs.component';
import { SessionService } from '../../../auth/application/session.service';

@Component({
  selector: 'app-accounting-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="accounting-workspace">
      <app-section-tabs label="Navigation comptable" [tabs]="tabs()" />
      <router-outlet />
    </div>
  `,
})
export class AccountingSection {
  private readonly session = inject(SessionService);
  readonly tabs = computed<SectionTab[]>(() => [
    ...(this.session.can('users.manage')
      ? [
          { label: 'Vue d’ensemble', path: '/comptabilite', exact: true },
          { label: 'TVA mensuelle', path: '/comptabilite/tva' },
        ]
      : []),
    { label: 'Trésorerie', path: '/comptabilite/tresorerie', exact: true },
    { label: 'Dépenses', path: '/comptabilite/depenses', exact: true },
  ]);
}
