import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { formatMoney } from '../../../dashboard/domain/dashboard.contract';
import type { SyscohadaStatements } from '../domain/syscohada.contract';

/** Les quatre états du système normal, avec l'exercice précédent quand il existe. */
@Component({
  selector: 'app-syscohada-statements',
  templateUrl: './syscohada-statements.component.html',
  styleUrl: './syscohada-statements.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SyscohadaStatementsComponent {
  readonly statements = input.required<SyscohadaStatements>();
  readonly money = formatMoney;
  readonly tables = computed(() => {
    const { balanceSheet, incomeStatement, cashFlow } = this.statements();
    return [
      { title: 'Bilan — actif', lines: balanceSheet.assets },
      { title: 'Bilan — passif', lines: balanceSheet.liabilities },
      { title: 'Compte de résultat', lines: incomeStatement },
      { title: 'Tableau des flux de trésorerie', lines: cashFlow },
    ].map((table) => ({ ...table, compared: table.lines.some((line) => line.previous !== null) }));
  });
}
