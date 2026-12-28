import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';

@Component({
  selector: 'app-inventory-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation des stocks" [tabs]="tabs" />
    <router-outlet />
  `,
})
export class InventorySection {
  readonly tabs: SectionTab[] = [
    { label: 'Vue des stocks', path: '/stocks', exact: true },
    { label: 'Transferts', path: '/stocks/transferts' },
    { label: 'Inventaires', path: '/stocks/inventaires' },
    { label: 'Alertes', path: '/stocks/alertes' },
  ];
}
