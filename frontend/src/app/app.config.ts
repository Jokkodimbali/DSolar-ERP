import { inject, type ApplicationConfig, LOCALE_ID, provideAppInitializer } from '@angular/core';
import {
  PreloadAllModules,
  provideRouter,
  RouteReuseStrategy,
  withComponentInputBinding,
  withPreloading,
} from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { routes } from './app.routes';
import { clientPositionInterceptor } from './core/api/client-position.interceptor';
import { authInterceptor } from './core/api/auth.interceptor';
import { routeCacheInvalidationInterceptor } from './core/api/route-cache-invalidation.interceptor';
import { toastInterceptor } from './core/api/toast.interceptor';
import { AuthenticatedRouteReuseStrategy } from './core/routing/authenticated-route-reuse.strategy';
import { PwaInstallService } from './shared/application/pwa-install.service';
registerLocaleData(localeFr);
export const appConfig: ApplicationConfig = {
  providers: [
    provideAppInitializer(() => {
      void inject(PwaInstallService);
    }),
    // Les autres pages sont téléchargées après l’affichage : changer de page devient immédiat.
    provideRouter(routes, withComponentInputBinding(), withPreloading(PreloadAllModules)),
    { provide: RouteReuseStrategy, useClass: AuthenticatedRouteReuseStrategy },
    provideHttpClient(
      withInterceptors([
        toastInterceptor,
        authInterceptor,
        clientPositionInterceptor,
        routeCacheInvalidationInterceptor,
      ]),
    ),
    { provide: LOCALE_ID, useValue: 'fr-SN' },
  ],
};
