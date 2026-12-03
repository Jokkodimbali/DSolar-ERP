import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

type StatusTone = 'success' | 'pending' | 'progress' | 'warning' | 'danger' | 'info' | 'neutral';

@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="ui-status"
      [class.ui-status-active]="tone() === 'success'"
      [class.ui-status--success]="tone() === 'success'"
      [class.ui-status--pending]="tone() === 'pending'"
      [class.ui-status--progress]="tone() === 'progress'"
      [class.ui-status--warning]="tone() === 'warning'"
      [class.ui-status--danger]="tone() === 'danger'"
      [class.ui-status--info]="tone() === 'info'"
      [class.ui-status--neutral]="tone() === 'neutral'"
      >{{ text() }}</span
    >
  `,
})
export class StatusBadgeComponent {
  readonly active = input<boolean | undefined>(undefined);
  readonly activeLabel = input('Actif');
  readonly inactiveLabel = input('Inactif');
  readonly status = input<string | undefined>();
  readonly label = input<string | undefined>();

  readonly text = computed(() => {
    const suppliedLabel = this.label();
    if (suppliedLabel !== undefined) return suppliedLabel;
    if (this.active() !== undefined && this.status() === undefined) {
      return this.active() ? this.activeLabel() : this.inactiveLabel();
    }
    return this.status() ?? '';
  });

  readonly tone = computed<StatusTone>(() => {
    if (this.active() !== undefined && this.status() === undefined) {
      return this.active() ? 'success' : 'neutral';
    }

    const normalized = `${this.status() ?? ''} ${this.label() ?? ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();

    if (
      /CANCEL|ANNULE|REJECT|REFUS|FAILED|ERROR|VOID|REVERS|CONTREPASS|OUT_OF_STOCK|RUPTURE/.test(normalized)
    )
      return 'danger';
    if (/PARTIALLY|PARTIEL|DISCREPANCY|ECART|OVERDUE|EXPIRE|RETARD|LOW_STOCK|STOCK FAIBLE/.test(normalized))
      return 'warning';
    if (/INACTIVE|DISABLED|DESACTIVE|INACTIF/.test(normalized)) return 'neutral';
    if (/DRAFT|BROUILLON|PENDING|ATTENTE|UNPAID|IMPAYE|OPEN/.test(normalized)) return 'pending';
    if (/APPROV|ISSUED|EMIS|SHIPPED|EXPEDIE|PROCESS|IN_PROGRESS|EN COURS/.test(normalized)) return 'progress';
    if (/UNREAD|NON LUE/.test(normalized)) return 'info';
    if (
      /ACTIVE|ACTIF|CONFIRM|VALID|RECEIV|RECEPTIONN|ACCEPT|PAID|PAYEE|ENCAISS|DELIVERED|LIVREE|COMPLETED|CLOSED|CLOTURE/.test(
        normalized,
      )
    )
      return 'success';
    return 'neutral';
  });
}
