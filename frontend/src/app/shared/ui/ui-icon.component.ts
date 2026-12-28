import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type UiIcon =
  | 'home'
  | 'dashboard'
  | 'store'
  | 'user'
  | 'menu'
  | 'trend'
  | 'box'
  | 'wallet'
  | 'bell'
  | 'search'
  | 'alert'
  | 'refresh'
  | 'clock'
  | 'cart'
  | 'layers'
  | 'calendar'
  | 'eye'
  | 'edit'
  | 'settings'
  | 'trash'
  | 'check'
  | 'plus'
  | 'download'
  | 'print'
  | 'receipt'
  | 'message'
  | 'chevron-left'
  | 'sprout'
  | 'wrench'
  | 'zap'
  | 'invoice';

const paths: Record<UiIcon, string> = {
  home: 'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
  dashboard: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  store: 'M4 10v11h16V10 M3 10l2-7h14l2 7 M3 10c0 4 6 4 6 0 0 4 6 4 6 0 0 4 6 4 6 0 M10 21v-6h4v6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  trend: 'm3 17 6-6 4 4 7-9 M15 6h5v5 M3 21h18',
  box: 'm12 3 9 5v9l-9 5-9-5V8z M3 8l9 5 9-5 M12 13v9 M7.5 5.5l9 5',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  search: 'M15 15l6 6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  alert: 'M12 3 2 21h20L12 3z M12 9v5 M12 17v1',
  refresh: 'M20 7v5h-5 M4 17v-5h5 M5.5 8a7.5 7.5 0 0 1 12.5-3l2 2 M4 17l2 2a7.5 7.5 0 0 0 12.5-3',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',
  cart: 'M2 3h3l3 12h11l2-9H6 M9 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2 M18 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2',
  layers: 'm12 3 10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5',
  calendar: 'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18',
  wallet: 'M3 6h18v14H3z M3 6l15-3v3 M21 11h-7v4h7',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7 M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  edit: 'm14 5 5 5 M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z M13 20h8',
  settings: 'M4 6h16 M7 6V4 M4 12h16 M16 12v-2 M4 18h16 M10 18v-2',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 15H6L5 6 M10 11v6 M14 11v6',
  check: 'm5 12 4 4L19 6',
  plus: 'M12 5v14 M5 12h14',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  print: 'M7 9V3h10v6 M7 18H4v-8h16v8h-3 M7 14h10v7H7z',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  message:
    'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.7 8.7 0 0 1-4-.98L3 21l1.98-5.5A8.5 8.5 0 1 1 21 11.5z M8 11.5h.01 M12.5 11.5h.01 M17 11.5h.01',
  'chevron-left': 'm15 18-6-6 6-6 M20 12H9',
  sprout: 'M12 21v-9 M12 12c0-5 4-8 9-8 0 5-3 9-9 9 M12 15c0-4-3-7-9-7 0 4 2 8 9 8',
  wrench: 'M14.7 6.3a5 5 0 0 0-6.4 6.4L3 18l3 3 5.3-5.3a5 5 0 0 0 6.4-6.4l-3 3-3-3z',
  invoice: 'M6 2h9l5 5v15H6z M15 2v5h5 M9 12h7 M9 16h7',
  zap: 'M13 2 4 14h7l-1 8 10-13h-7z',
};

@Component({
  selector: 'app-ui-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path [attr.d]="paths[name()]" />
    </svg>
  `,
})
export class UiIconComponent {
  readonly name = input.required<UiIcon>();
  readonly paths = paths;
}
