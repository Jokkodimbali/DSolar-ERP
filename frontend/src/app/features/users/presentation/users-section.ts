import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';
import { SessionService } from '../../auth/application/session.service';

@Component({
  selector: 'app-users-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-section-tabs label="Navigation des utilisateurs" [tabs]="tabs()" />
    <router-outlet />
  `,
})
export class UsersSection {
  private readonly session = inject(SessionService);
  readonly tabs = computed<SectionTab[]>(() => [
    ...(this.session.can('users.manage')
      ? [{ label: 'Gestion des utilisateurs', path: '/utilisateurs', exact: true }]
      : []),
    { label: 'Mon compte', path: '/utilisateurs/mon-compte' },
  ]);
}
