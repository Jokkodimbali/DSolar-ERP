import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SectionTabsComponent, type SectionTab } from '../../../shared/ui/section-tabs.component';
import { SessionService } from '../../auth/application/session.service';

@Component({
  selector: 'app-sales-section',
  imports: [RouterOutlet, SectionTabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sales-workspace">
      <app-section-tabs class="sales-section-tabs" label="Navigation des ventes" [tabs]="tabs()" />
      <router-outlet />
    </div>
  `,
})
export class SalesSection {
  private readonly session = inject(SessionService);
  readonly tabs = computed<SectionTab[]>(() =>
    this.session.can('sales.read')
      ? [
          ...(this.session.can('sales.manage', 'sales.read', 'products.read', 'stores.read')
            ? [{ label: 'Nouveau document', path: '/ventes/nouvelle' }]
            : []),
          { label: 'Commandes', path: '/ventes/commandes' },
          { label: 'Devis proforma', path: '/ventes/proformas' },
          { label: 'Factures', path: '/ventes/factures' },
          { label: 'Tickets de caisse', path: '/ventes/tickets' },
          { label: 'Archives PDF', path: '/ventes/archives-pdf' },
          { label: 'Avoirs', path: '/ventes/avoirs' },
          { label: 'Clients', path: '/ventes/clients' },
        ]
      : [],
  );
}
