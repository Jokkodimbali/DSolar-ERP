import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { goalFigures, goalProgress, type CommercialSnapshot } from '../domain/commercial-dashboard.contract';
import { formatMoney } from '../domain/dashboard.contract';

@Component({
  selector: 'app-commercial-goals',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel commercial-goals">
      <div class="dashboard-report-heading">
        <h2 class="ui-section-title">Objectifs du mois</h2>
        <ng-content />
      </div>
      @if (anyGoal()) {
        @for (goal of goals(); track goal.label) {
          <div class="commercial-goal">
            <div class="commercial-goal-line">
              <strong>{{ goal.label }}</strong>
              <span>{{ goal.progress === null ? 'Non fixé' : goal.progress + ' %' }}</span>
            </div>
            <progress
              max="100"
              [value]="goal.progress ?? 0"
              [attr.aria-label]="goal.label"
              [attr.aria-valuetext]="
                goal.progress === null ? 'Aucun objectif' : goal.value + ' sur ' + goal.target
              "
            ></progress>
            <small class="muted">
              {{ goal.progress === null ? goal.value : goal.value + ' sur ' + goal.target }}
            </small>
          </div>
        }
        @if (report().team.length) {
          <small class="muted">Seuls les commerciaux qui ont un objectif sont comptés.</small>
        }
      } @else {
        <p class="muted">Aucun objectif fixé pour ce mois.</p>
      }
    </section>
  `,
})
export class CommercialGoalsComponent {
  readonly report = input.required<CommercialSnapshot>();
  readonly goals = computed(() => {
    const { revenue, sales, collected, targets } = goalFigures(this.report());
    return [
      {
        label: 'Chiffre d’affaires',
        value: formatMoney(revenue),
        target: formatMoney(targets.revenue),
        progress: goalProgress(revenue, targets.revenue),
      },
      {
        label: 'Ventes',
        value: String(sales),
        target: String(targets.sales),
        progress: goalProgress(sales, targets.sales),
      },
      {
        label: 'Encaissements',
        value: formatMoney(collected),
        target: formatMoney(targets.collected),
        progress: goalProgress(collected, targets.collected),
      },
    ];
  });
  readonly anyGoal = computed(() => this.goals().some((goal) => goal.progress !== null));
}
