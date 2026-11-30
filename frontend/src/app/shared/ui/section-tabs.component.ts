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
    <nav class="section-tabs" [attr.aria-label]="label()">
      @for (tab of tabs(); track tab.path) {
        <a
          [routerLink]="tab.path"
          routerLinkActive="active"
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
    .section-tabs {
      display: flex;
      gap: 0.35rem;
      overflow-x: auto;
      margin-bottom: 1rem;
      border-bottom: 1px solid var(--ui-panel-border, #dedbd7);
      scrollbar-width: thin;
    }
    .section-tabs a {
      flex: 0 0 auto;
      padding: 0.7rem 1rem;
      border-bottom: 3px solid transparent;
      color: var(--muted);
      font-weight: 600;
      text-decoration: none;
    }
    .section-tabs a:hover,
    .section-tabs a.active {
      color: var(--accent);
    }
    .section-tabs a.active {
      border-bottom-color: var(--accent);
    }
  `,
})
export class SectionTabsComponent {
  readonly label = input.required<string>();
  readonly tabs = input.required<SectionTab[]>();
}
