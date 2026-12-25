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
      <section class="sales-masthead" aria-labelledby="sales-workspace-title">
        <div class="sales-masthead-copy">
          <p class="sales-kicker">ESPACE COMMERCIAL</p>
          <h2 id="sales-workspace-title">Ventes & relation client</h2>
          <p>Un suivi clair des commandes, documents commerciaux et encaissements.</p>
        </div>
        <div class="sales-masthead-note" aria-hidden="true">
          <span class="sales-masthead-mark">V</span>
          <span>Cycle commercial<br /><strong>devis · commande · facture</strong></span>
        </div>
      </section>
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
