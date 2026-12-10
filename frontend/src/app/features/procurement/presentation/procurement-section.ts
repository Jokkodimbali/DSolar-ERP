import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UiIconComponent, type UiIcon } from '../../../shared/ui/ui-icon.component';
import { SessionService } from '../../auth/application/session.service';

interface ProcurementDestination {
  label: string;
  description: string;
  path: string;
  icon: UiIcon;
  step: string;
  exact?: boolean;
}

@Component({
  selector: 'app-procurement-section',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './procurement-section.html',
  styleUrl: './procurement-section.css',
})
export class ProcurementSection {
  private readonly session = inject(SessionService);
  readonly destinations = computed<ProcurementDestination[]>(() => [
    ...(this.session.can('inventory.manage')
      ? [
          {
            label: 'Fournisseurs',
            description: 'Répertoire partenaires',
            path: '/approvisionnements/fournisseurs',
            icon: 'store' as const,
            step: '01',
            exact: true,
          },
          {
            label: 'Commandes',
            description: 'Préparation des achats',
            path: '/approvisionnements/commandes',
            icon: 'cart' as const,
            step: '02',
          },
          {
            label: 'Réceptions',
            description: 'Entrées en stock',
            path: '/approvisionnements/receptions',
            icon: 'box' as const,
            step: '03',
          },
        ]
      : []),
    ...(this.session.can('users.manage', 'inventory.manage')
      ? [
          {
            label: 'Retours',
            description: 'Retours et avoirs',
            path: '/approvisionnements/retours',
            icon: 'refresh' as const,
            step: '04',
          },
        ]
      : []),
  ]);
}
