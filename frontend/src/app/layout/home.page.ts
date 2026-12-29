import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionService } from '../features/auth/application/session.service';
import { PageHeaderComponent } from '../shared/ui/page-header.component';
import { UiIconComponent } from '../shared/ui/ui-icon.component';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, PageHeaderComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      eyebrow="ESPACE DE TRAVAIL"
      [heading]="'Bienvenue, ' + (session.user()?.nomComplet ?? '')"
      description="Retrouvez les modules accessibles à votre compte."
    />
    <section class="home-welcome panel">
      <div class="home-welcome-copy">
        <span class="eyebrow">VOTRE ESPACE DSOLAR</span>
        <h2>Les outils essentiels, au même endroit.</h2>
        <p class="muted">Choisissez un module pour reprendre votre activité là où vous en avez besoin.</p>
      </div>
      @if (session.can('sales.read') || session.can('users.manage')) {
        <a class="primary home-welcome-action" routerLink="/tableau-de-bord">
          Ouvrir le tableau de bord <app-ui-icon name="trend" />
        </a>
      }
    </section>
    <div class="home-module-heading">
      <div>
        <h2>Vos modules</h2>
        <p class="muted small">Accès selon vos autorisations</p>
      </div>
    </div>
    <div class="ui-shortcut-grid">
      @if (session.can('sales.read') || session.can('users.manage')) {
        <a class="panel ui-shortcut" routerLink="/tableau-de-bord">
          <span class="ui-kpi-icon"><app-ui-icon name="dashboard" /></span>
          <span><strong>Tableau de bord</strong><small>Indicateurs et activité</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('sales.read')) {
        <a class="panel ui-shortcut" routerLink="/ventes/commandes">
          <span class="ui-kpi-icon" data-tone="blue"><app-ui-icon name="cart" /></span>
          <span><strong>Commandes</strong><small>Consulter les ventes</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('stores.read', 'inventory.read')) {
        <a class="panel ui-shortcut" routerLink="/stocks">
          <span class="ui-kpi-icon" data-tone="orange"><app-ui-icon name="box" /></span>
          <span><strong>Stocks</strong><small>Quantités et disponibilités</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('products.read')) {
        <a class="panel ui-shortcut" routerLink="/produits">
          <span class="ui-kpi-icon" data-tone="blue"><app-ui-icon name="layers" /></span>
          <span><strong>Catalogue produits</strong><small>Matériel et caractéristiques</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('inventory.manage')) {
        <a class="panel ui-shortcut" routerLink="/approvisionnements">
          <span class="ui-kpi-icon" data-tone="green"><app-ui-icon name="store" /></span>
          <span><strong>Approvisionnements</strong><small>Fournisseurs, commandes et réceptions</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('stores.manage')) {
        <a class="panel ui-shortcut" routerLink="/parametres?section=stores">
          <span class="ui-kpi-icon" data-tone="green"><app-ui-icon name="store" /></span>
          <span>
            <strong>Configuration des magasins</strong>
            <small>Informations, statuts et affectations</small> </span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('users.manage') || session.can('products.manage') || session.can('stores.manage')) {
        <a class="panel ui-shortcut" routerLink="/comptabilite">
          <span class="ui-kpi-icon"><app-ui-icon name="wallet" /></span>
          <span><strong>Comptabilité</strong><small>Écritures et états automatiques</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('users.manage')) {
        <a class="panel ui-shortcut" routerLink="/parametres">
          <span class="ui-kpi-icon"><app-ui-icon name="settings" /></span>
          <span><strong>Paramètres</strong><small>Informations et préférences de l’entreprise</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      @if (session.can('users.manage')) {
        <a class="panel ui-shortcut" routerLink="/audit">
          <span class="ui-kpi-icon"><app-ui-icon name="clock" /></span>
          <span><strong>Journal d’audit</strong><small>Traçabilité des opérations</small></span
          ><span class="shortcut-arrow">→</span>
        </a>
      }
      <a class="panel ui-shortcut" routerLink="/notifications">
        <span class="ui-kpi-icon"><app-ui-icon name="bell" /></span>
        <span><strong>Notifications</strong><small>Historique et alertes</small></span
        ><span class="shortcut-arrow">→</span>
      </a>
      <a class="panel ui-shortcut" routerLink="/utilisateurs/mon-compte">
        <span class="ui-kpi-icon"><app-ui-icon name="user" /></span>
        <span><strong>Mon compte</strong><small>Identité et autorisations</small></span
        ><span class="shortcut-arrow">→</span>
      </a>
    </div>
  `,
})
export class HomePage {
  readonly session = inject(SessionService);
}
