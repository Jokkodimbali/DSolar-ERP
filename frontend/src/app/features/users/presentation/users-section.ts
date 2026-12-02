import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';

@Component({
  selector: 'app-users-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation des utilisateurs" [tabs]="tabs" />
    <router-outlet />
  `,
})
export class UsersSection {
  readonly tabs: SectionTab[] = [{ label: 'Mon compte', path: '/utilisateurs/mon-compte' }];
}
