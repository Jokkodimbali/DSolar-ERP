import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiIconComponent } from './ui-icon.component';

@Component({
  selector: 'app-page-header',
  imports: [RouterLink, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (backLink(); as link) {
      <a class="record-back" [routerLink]="link"><app-ui-icon name="chevron-left" /> {{ backLabel() }}</a>
    }
    <div class="page-heading">
      <div>
        <p class="eyebrow">{{ eyebrow() }}</p>
        <div class="record-title">
          <h1>{{ heading() }}</h1>
          <ng-content select="[headingBadge]" />
        </div>
        <p class="muted">{{ description() }}</p>
      </div>
      <div class="ui-actions"><ng-content /></div>
    </div>
  `,
})
export class PageHeaderComponent {
  readonly eyebrow = input.required<string>();
  readonly heading = input.required<string>();
  readonly description = input.required<string>();
  /** Page de détail : lien de retour au-dessus du titre. */
  readonly backLink = input<string | string[] | null>(null);
  readonly backLabel = input('Retour');
}
