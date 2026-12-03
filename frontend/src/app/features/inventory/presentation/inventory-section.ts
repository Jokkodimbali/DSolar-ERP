import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { UiIconComponent, type UiIcon } from '../../../shared/ui/ui-icon.component';

@Component({
  selector: 'app-inventory-section',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './inventory-section.html',
  styleUrl: './inventory-section.css',
})
export class InventorySection {
  readonly tabs: { label: string; description: string; path: string; icon: UiIcon; exact?: boolean }[] = [
    {
      label: 'Vue des stocks',
      description: 'Disponibilités par magasin',
      path: '/stocks',
      icon: 'layers',
      exact: true,
    },
    {
      label: 'Transferts',
      description: 'Mouvements inter-magasins',
      path: '/stocks/transferts',
      icon: 'store',
    },
    { label: 'Inventaires', description: 'Comptages et écarts', path: '/stocks/inventaires', icon: 'check' },
    { label: 'Alertes', description: 'Ruptures et seuils bas', path: '/stocks/alertes', icon: 'alert' },
  ];
  readonly exactRoute = { exact: true };
}
