import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';
import { SessionService } from '../../auth/application/session.service';

@Component({
  selector: 'app-procurement-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation des approvisionnements" [tabs]="tabs()" />
    <router-outlet />
  `,
})
export class ProcurementSection {
  private readonly session = inject(SessionService);
  readonly tabs = computed<SectionTab[]>(() => [
    ...(this.session.can('inventory.manage')
      ? [
          { label: 'Fournisseurs', path: '/approvisionnements/fournisseurs' },
          { label: 'Commandes', path: '/approvisionnements/commandes' },
          { label: 'Réceptions', path: '/approvisionnements/receptions' },
        ]
      : []),
    ...(this.session.can('users.manage', 'inventory.manage')
      ? [{ label: 'Retours', path: '/approvisionnements/retours' }]
      : []),
  ]);
}
