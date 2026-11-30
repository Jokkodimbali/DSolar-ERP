import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';

@Component({
  selector: 'app-dashboard-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation du tableau de bord" [tabs]="tabs" />
    <router-outlet />
  `,
})
export class DashboardSection {
  readonly tabs: SectionTab[] = [
    { label: 'Vue d’ensemble', path: '/tableau-de-bord', exact: true },
    { label: 'Activité', path: '/tableau-de-bord/activite' },
  ];
}
