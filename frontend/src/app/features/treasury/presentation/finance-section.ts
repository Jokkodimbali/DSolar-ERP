import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';

@Component({
  selector: 'app-finance-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation financière" [tabs]="tabs" />
    <router-outlet />
  `,
})
export class FinanceSection {
  readonly tabs: SectionTab[] = [
    { label: 'Trésorerie', path: '/gestion-financiere/tresorerie' },
    { label: 'Dépenses', path: '/gestion-financiere/depenses' },
  ];
}
