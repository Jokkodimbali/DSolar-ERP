import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export interface SectionTab {
  label: string;
  path: string;
  exact?: boolean;
}

@Component({
  selector: 'app-section-tabs',
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="ui-tabs" [attr.aria-label]="label()">
      @for (tab of tabs(); track tab.path) {
        <a
          [routerLink]="tab.path"
          routerLinkActive="is-active"
          [routerLinkActiveOptions]="{ exact: tab.exact ?? false }"
          >{{ tab.label }}</a
        >
      }
    </nav>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class SectionTabsComponent {
  readonly label = input.required<string>();
  readonly tabs = input.required<SectionTab[]>();
}
