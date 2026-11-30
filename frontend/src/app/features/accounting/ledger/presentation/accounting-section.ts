import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../../shared/ui/section-tabs.component';

@Component({
  selector: 'app-accounting-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation comptable" [tabs]="tabs" />
    <router-outlet />
  `,
})
export class AccountingSection {
  readonly tabs: SectionTab[] = [
    { label: 'Vue comptable', path: '/comptabilite', exact: true },
    { label: 'Configuration', path: '/comptabilite/parametres' },
    { label: 'Banque', path: '/comptabilite/banque' },
  ];
}
