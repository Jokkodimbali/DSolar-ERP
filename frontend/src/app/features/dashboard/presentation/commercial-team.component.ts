import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiIconComponent } from '../../../shared/ui/ui-icon.component';
import { formatRate, goalProgress, type CommercialTeamRow } from '../domain/commercial-dashboard.contract';
import { UNASSIGNED } from '../../sales/domain/customer.contract';
import { formatMoney } from '../domain/dashboard.contract';

@Component({
  selector: 'app-commercial-team',
  imports: [RouterLink, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel">
      <div class="dashboard-report-heading">
        <h2 class="ui-section-title"><app-ui-icon name="user" /> Résultats par commercial</h2>
        <a class="dashboard-see-all" routerLink="/ventes/clients" [queryParams]="unassigned"
          >Attribuer des clients →</a
        >
      </div>
      @if (rows().length) {
        <div class="ui-table" role="region" aria-label="Résultats par commercial" tabindex="0">
          <table>
            <thead>
              <tr>
                <th scope="col">Commercial</th>
                <th scope="col">Chiffre d’affaires net</th>
                <th scope="col">Ventes</th>
                <th scope="col">Encaissements</th>
                <th scope="col">Créances</th>
                <th scope="col">Conversion</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.commercialId) {
                <tr>
                  <td>
                    <div>
                      <strong>{{ row.name ?? 'Sans commercial' }}</strong>
                      @if (!row.active) {
                        <small class="commercial-secondary">Compte désactivé</small>
                      }
                    </div>
                  </td>
                  <td>
                    <div>
                      {{ money(row.revenue) }}
                      <small class="commercial-secondary">{{ goal(row.revenue, row.targets.revenue) }}</small>
                    </div>
                  </td>
                  <td>
                    <div>
                      {{ row.sales }}
                      <small class="commercial-secondary">{{ goal(row.sales, row.targets.sales) }}</small>
                    </div>
                  </td>
                  <td>
                    <div>
                      {{ money(row.collected) }}
                      <small class="commercial-secondary">{{
                        goal(row.collected, row.targets.collected)
                      }}</small>
                    </div>
                  </td>
                  <td>
                    <div>
                      {{ money(row.outstanding) }}
                      @if (row.overdue !== '0.00') {
                        <small class="commercial-secondary commercial-late"
                          >{{ money(row.overdue) }} en retard</small
                        >
                      }
                    </div>
                  </td>
                  <td>
                    <div>
                      {{ row.proformas ? rate(row.conversionRate) : '—' }}
                      <small class="commercial-secondary"
                        >{{ row.converted }} sur {{ row.proformas }} devis</small
                      >
                    </div>
                  </td>
                  <td>
                    @if (row.commercialId && row.active) {
                      <div class="ui-actions">
                        <button
                          type="button"
                          class="secondary table-action table-action--view table-action--icon"
                          [attr.aria-label]="'Voir le détail : ' + row.name"
                          title="Voir le détail"
                          (click)="selected.emit(row)"
                        >
                          <app-ui-icon name="eye" /> Détail
                        </button>
                        <button
                          type="button"
                          class="secondary table-action table-action--edit table-action--icon"
                          [attr.aria-label]="'Fixer les objectifs : ' + row.name"
                          title="Fixer les objectifs"
                          (click)="goals.emit(row)"
                        >
                          <app-ui-icon name="trend" /> Objectifs
                        </button>
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted">Créez un compte Commercial dans Paramètres → Utilisateurs pour suivre ses ventes.</p>
      }
    </section>
  `,
})
export class CommercialTeamComponent {
  readonly rows = input.required<readonly CommercialTeamRow[]>();
  readonly selected = output<CommercialTeamRow>();
  readonly goals = output<CommercialTeamRow>();
  readonly money = formatMoney;
  readonly rate = formatRate;
  readonly unassigned = { commercial: UNASSIGNED };

  goal(value: string | number, target: string | number): string {
    const progress = goalProgress(value, target);
    return progress === null ? 'Sans objectif' : `${progress} % de l’objectif`;
  }
}
