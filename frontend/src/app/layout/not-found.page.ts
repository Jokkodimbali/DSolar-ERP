import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent } from '../shared/ui/empty-state.component';
import { PageHeaderComponent } from '../shared/ui/page-header.component';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, PageHeaderComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-page-header
      eyebrow="ERREUR 404"
      heading="Page introuvable"
      description="Cette adresse ne correspond à aucune page de DSolar ERP."
    />
    <section class="panel">
      <app-empty-state
        heading="La page demandée n’existe pas"
        description="Vérifiez l’adresse saisie, ou revenez à l’accueil pour continuer."
      >
        <a class="primary" routerLink="/">Retour à l’accueil</a>
      </app-empty-state>
    </section>
  `,
})
export class NotFoundPage {}
