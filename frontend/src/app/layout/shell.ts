import { DOCUMENT } from '@angular/common';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  HostListener,
  inject,
  signal,
  type ElementRef,
  viewChild,
} from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { GlobalSearchComponent } from '../features/search/presentation/global-search.component';
import { NotificationsComponent } from '../features/notifications/presentation/notifications.component';
import { UiIconComponent } from '../shared/ui/ui-icon.component';
import { DismissOutsideDirective } from '../shared/ui/dismiss-outside.directive';
import { SessionService } from '../features/auth/application/session.service';
import { ApplicationPreferencesService } from '../features/settings/application/application-preferences.service';
import { PwaInstallService } from '../shared/application/pwa-install.service';
import { TableLabelsDirective } from '../shared/ui/table-labels.directive';
@Component({
  selector: 'app-shell',
  imports: [
    TableLabelsDirective,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    UiIconComponent,
    NotificationsComponent,
    GlobalSearchComponent,
    DismissOutsideDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: ` <div class="workspace" [class.menu-open]="menuOpen()" [class.sidebar-collapsed]="collapsed()">
    <aside
      class="sidebar"
      aria-label="Navigation principale"
      id="main-navigation"
      [appDismissOutside]="menuOpen()"
      dismissExceptions="[data-menu-trigger]"
      (dismissed)="dismissNavigation($event, menuTrigger)"
    >
      <div class="sidebar-brand-row">
        <a class="brand" routerLink="/" (click)="menuOpen.set(false)">
          <img
            class="company-logo"
            src="d-solar-and-agri.svg"
            width="245"
            height="160"
            alt="D-Solar and Agri"
          />
        </a>
        <button
          type="button"
          class="sidebar-collapse"
          (click)="collapsed.set(!collapsed())"
          [attr.aria-expanded]="!collapsed()"
          aria-controls="main-navigation"
          [attr.aria-label]="collapsed() ? 'Développer le menu' : 'Réduire le menu'"
        >
          <app-ui-icon name="chevron-left" [class.is-collapsed]="collapsed()" />
        </button>
        <button
          type="button"
          class="sidebar-dismiss"
          (click)="menuOpen.set(false)"
          aria-label="Fermer le menu"
        >
          <app-ui-icon name="chevron-left" />
        </button>
      </div>
      <nav #sidebarNavigation class="sidebar-navigation" aria-label="Rubriques de navigation">
        <div class="sidebar-group">
          <span class="sidebar-group-title">Espace de travail</span>
          @if (!session.can('sales.read', 'users.manage')) {
            <a
              routerLink="/"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: true }"
              (click)="menuOpen.set(false)"
              aria-label="Accueil"
              title="Accueil"
              ><app-ui-icon name="home" /><span class="nav-text">Accueil</span></a
            >
          }
          @if (session.can('sales.read', 'users.manage')) {
            <a
              routerLink="/tableau-de-bord"
              routerLinkActive="active"
              (click)="menuOpen.set(false)"
              aria-label="Tableau de bord"
              title="Tableau de bord"
              ><app-ui-icon name="dashboard" /><span class="nav-text">Tableau de bord</span></a
            >
          }
        </div>
        @if (
          session.can('sales.read', 'products.read', 'stores.read', 'inventory.read') ||
          session.can('users.manage')
        ) {
          <div class="sidebar-group">
            <span class="sidebar-group-title">Opérations</span>
            @if (session.can('sales.read')) {
              <a
                routerLink="/ventes"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Ventes"
                title="Ventes"
                ><app-ui-icon name="cart" /><span class="nav-text">Ventes</span></a
              >
            }
            @if (session.can('products.read')) {
              <a
                routerLink="/materiel-solaire"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Matériel solaire"
                title="Matériel solaire"
              >
                <app-ui-icon name="layers" /><span class="nav-text">Matériel solaire</span>
              </a>
              <a
                routerLink="/materiel-agricole"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Matériel agricole"
                title="Matériel agricole"
              >
                <app-ui-icon name="sprout" /><span class="nav-text">Matériel agricole</span>
              </a>
              <a
                routerLink="/materiel-plomberie"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Matériel de plomberie"
                title="Matériel de plomberie"
              >
                <app-ui-icon name="wrench" /><span class="nav-text">Matériel de plomberie</span>
              </a>
              <a
                routerLink="/electricite"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Matériel électrique"
                title="Matériel électrique"
              >
                <app-ui-icon name="zap" /><span class="nav-text">Matériel électrique</span>
              </a>
            }
            @if (session.can('stores.read', 'inventory.read')) {
              <a
                routerLink="/stocks"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Stocks"
                title="Stocks"
                ><app-ui-icon name="box" /><span class="nav-text">Stocks</span></a
              >
            }
            @if (session.can('inventory.manage')) {
              <a
                routerLink="/approvisionnements"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Approvisionnements"
                title="Approvisionnements"
                ><app-ui-icon name="store" /><span class="nav-text">Approvisionnements</span></a
              >
            } @else if (session.can('users.manage')) {
              <a
                routerLink="/approvisionnements/retours"
                routerLinkActive="active"
                (click)="menuOpen.set(false)"
                aria-label="Approvisionnements"
                title="Approvisionnements"
                ><app-ui-icon name="store" /><span class="nav-text">Approvisionnements</span></a
              >
            }
          </div>
        }
        @if (session.can('users.manage', 'sales.read')) {
          <div class="sidebar-group">
            <span class="sidebar-group-title">Pilotage</span>
            <a
              [routerLink]="session.can('users.manage') ? '/comptabilite' : '/comptabilite/tresorerie'"
              routerLinkActive="active"
              (click)="menuOpen.set(false)"
              aria-label="Comptabilité"
              title="Comptabilité"
              ><app-ui-icon name="wallet" /><span class="nav-text">Comptabilité</span></a
            >
          </div>
        }
        @if (session.can('users.manage') || session.can('products.manage') || session.can('stores.manage')) {
          <div class="sidebar-group">
            <span class="sidebar-group-title">Administration</span>
            <a
              routerLink="/audit"
              routerLinkActive="active"
              (click)="menuOpen.set(false)"
              aria-label="Journal d’audit"
              title="Journal d’audit"
              ><app-ui-icon name="clock" /><span class="nav-text">Journal d’audit</span></a
            >
            <a
              routerLink="/parametres"
              routerLinkActive="active"
              (click)="menuOpen.set(false)"
              aria-label="Paramètres"
              title="Paramètres"
              ><app-ui-icon name="settings" /><span class="nav-text">Paramètres</span></a
            >
          </div>
        }
      </nav>
      <div class="sidebar-bottom">
        <button
          type="button"
          class="sidebar-notifications"
          data-notification-trigger
          aria-label="Ouvrir les notifications"
          (click)="openNotifications()"
        >
          <app-ui-icon name="bell" /><span class="nav-text">Notifications</span>
        </button>
        <div class="sidebar-footer">
          <span class="sidebar-footer-mark"><app-ui-icon name="store" /></span>
          <span class="sidebar-footer-copy"
            ><strong>D-Solar and Agri</strong><small>Gestion intégrée</small></span
          >
        </div>
      </div>
    </aside>
    @if (menuOpen()) {
      <button
        type="button"
        class="navigation-backdrop"
        aria-label="Fermer le menu de navigation"
        (click)="dismissNavigation('outside', menuTrigger)"
      ></button>
    }
    <div class="workspace-main">
      <header class="topbar">
        <button
          class="menu-toggle secondary"
          #menuTrigger
          data-menu-trigger
          type="button"
          (click)="toggleNavigation(menuTrigger)"
          [attr.aria-expanded]="menuOpen()"
          aria-controls="main-navigation"
          [attr.aria-label]="menuOpen() ? 'Fermer le menu' : 'Ouvrir le menu'"
        >
          <app-ui-icon name="menu" /><span class="sr-only">Menu</span>
        </button>
        <span class="topbar-title"
          ><img
            class="mobile-company-logo"
            src="d-solar-and-agri.svg"
            width="245"
            height="160"
            alt="D-Solar and Agri"
          /><span class="desktop-brand">DSolar <span class="brand-accent">ERP</span></span></span
        >
        <app-global-search />
        <div class="user-actions">
          @if (session.can('sales.manage', 'sales.read', 'products.read', 'stores.read')) {
            <a class="primary new-sale-action" routerLink="/ventes/nouvelle" (click)="menuOpen.set(false)"
              >+ Nouvelle vente</a
            >
          }
          @if (pwaInstall.canInstall()) {
            <button
              class="secondary install-app-action"
              type="button"
              (click)="pwaInstall.install()"
              aria-label="Installer DSolar ERP sur cet ordinateur"
              title="Installer l’application"
            >
              <app-ui-icon name="download" />
              <span>Installer</span>
            </button>
          }
          <app-notifications />
          <details
            #account
            class="account-menu"
            [appDismissOutside]="accountOpen()"
            (toggle)="accountOpen.set(account.open)"
            (dismissed)="dismissAccount($event, account)"
          >
            <summary class="account-chip">
              <span class="account-avatar"><app-ui-icon name="user" /></span>
              <span class="account-label">
                <strong>{{ session.user()?.nomComplet }}</strong>
                <small>{{ roleLabel() }}</small>
              </span>
              <span class="sr-only">, menu du compte</span>
              <span class="account-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div class="account-dropdown panel" aria-label="Menu du compte">
              <div class="account-dropdown-heading">
                <span class="account-dropdown-avatar"><app-ui-icon name="user" /></span>
                <span class="account-dropdown-identity">
                  <strong>{{ session.user()?.nomComplet }}</strong>
                  <small>{{ session.can('users.manage') ? 'Administrateur' : 'Espace personnel' }}</small>
                </span>
              </div>
              <a
                class="account-dropdown-profile"
                routerLink="/utilisateurs/mon-compte"
                (click)="closeAccount($event)"
              >
                <app-ui-icon name="user" />
                <span>
                  <strong>Mon compte</strong>
                  <small>Identité et sécurité du compte</small>
                </span>
              </a>
              <div class="account-dropdown-divider" role="separator"></div>
              <button
                type="button"
                class="secondary account-dropdown-logout"
                [disabled]="loggingOut()"
                (click)="logout()"
              >
                {{ loggingOut() ? 'Déconnexion…' : 'Déconnexion' }}
              </button>
            </div>
          </details>
        </div>
      </header>
      <main class="page" appTableLabels><router-outlet /></main>
      <nav class="mobile-nav" aria-label="Navigation rapide">
        <a
          routerLink="/"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: true }"
          (click)="menuOpen.set(false)"
          aria-label="Accueil"
          ><app-ui-icon name="home" /><span class="nav-text">Accueil</span></a
        >
        @if (session.can('sales.read', 'users.manage')) {
          <a
            routerLink="/tableau-de-bord"
            routerLinkActive="active"
            (click)="menuOpen.set(false)"
            aria-label="Tableau de bord"
            ><app-ui-icon name="dashboard" /><span class="nav-text">Tableau de bord</span></a
          >
        }
        @if (session.can('sales.read')) {
          <a routerLink="/ventes" routerLinkActive="active" (click)="menuOpen.set(false)" aria-label="Ventes"
            ><app-ui-icon name="cart" /><span class="nav-text">Ventes</span></a
          >
        }
        @if (session.can('stores.read', 'inventory.read')) {
          <a routerLink="/stocks" routerLinkActive="active" (click)="menuOpen.set(false)" aria-label="Stocks"
            ><app-ui-icon name="box" /><span class="nav-text">Stocks</span></a
          >
        }
        <a
          routerLink="/utilisateurs/mon-compte"
          routerLinkActive="active"
          (click)="menuOpen.set(false)"
          aria-label="Mon compte"
          ><app-ui-icon name="user" /><span class="nav-text">Mon compte</span></a
        >
      </nav>
    </div>
  </div>`,
})
export class Shell {
  roleLabel(): string {
    if (this.session.can('users.manage')) return 'Administrateur';
    return this.session.can('sales.manage') ? 'Commercial' : 'Magasinier';
  }
  readonly session = inject(SessionService);
  readonly pwaInstall = inject(PwaInstallService);
  private readonly preferences = inject(ApplicationPreferencesService);
  private readonly document = inject(DOCUMENT);
  private readonly destroy = inject(DestroyRef);
  readonly menuOpen = signal(false);
  readonly collapsed = signal(false);
  readonly accountOpen = signal(false);
  private readonly sidebarNavigation = viewChild<ElementRef<HTMLElement>>('sidebarNavigation');

  constructor() {
    this.preferences.load();
    const view = this.document.defaultView;
    if (view) {
      const refreshTimer = view.setInterval(() => {
        if (!this.document.hidden) this.preferences.load();
      }, 60_000);
      this.destroy.onDestroy(() => view.clearInterval(refreshTimer));
    }
  }

  @HostListener('window:focus')
  @HostListener('document:visibilitychange')
  refreshPreferencesWhenActive(): void {
    if (!this.document.hidden) this.preferences.load();
  }

  dismissNavigation(reason: 'outside' | 'escape', trigger: HTMLButtonElement): void {
    this.menuOpen.set(false);
    if (reason === 'escape') trigger.focus();
  }

  toggleNavigation(trigger: HTMLButtonElement): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
      trigger.focus();
      return;
    }

    this.menuOpen.set(true);
    this.document.defaultView?.requestAnimationFrame(() => {
      this.sidebarNavigation()?.nativeElement.querySelector<HTMLElement>('a')?.focus();
    });
  }

  dismissAccount(reason: 'outside' | 'escape', account: HTMLDetailsElement): void {
    account.open = false;
    this.accountOpen.set(false);
    if (reason === 'escape') account.querySelector('summary')?.focus();
  }
  private readonly notifications = viewChild(NotificationsComponent);

  openNotifications(): void {
    this.menuOpen.set(false);
    this.notifications()?.open.set(true);
  }
  readonly loggingOut = signal(false);
  closeAccount(event: Event): void {
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.closest('details')?.removeAttribute('open');
    }
  }

  logout(): void {
    if (this.loggingOut()) return;
    this.loggingOut.set(true);
    this.session.logout().subscribe({
      error: () => {
        this.loggingOut.set(false);
      },
      complete: () => this.loggingOut.set(false),
    });
  }
}
