import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';
import { SessionService } from '../../auth/application/session.service';

@Component({
  selector: 'app-dashboard-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (admin) {
      <app-section-tabs label="Navigation du tableau de bord" [tabs]="tabs" />
    }
    <router-outlet />
  `,
})
export class DashboardSection {
  /** Un commercial n’a qu’une page : lui montrer un onglet unique serait inutile. */
  readonly admin = inject(SessionService).can('users.manage');
  readonly tabs: SectionTab[] = [
    { label: 'Vue d’ensemble', path: '/tableau-de-bord', exact: true },
    { label: 'Performances commerciales', path: '/tableau-de-bord/commercial' },
    { label: 'Activité', path: '/tableau-de-bord/activite' },
  ];
}
