import { HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { ToastService } from '../../shared/ui/toast.service';
import { isInternalApi } from './api-contract';
import { errorMessage } from './http-error';

export const toastInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isInternalApi(request.url)) return next(request);
  const toasts = inject(ToastService);
  return next(request).pipe(
    tap((event) => {
      if (!(event instanceof HttpResponse) || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
      // Cette lecture passe par POST à cause de sa longue liste de produits : rien n’a été enregistré.
      if (request.url.endsWith('/products/commercial-options')) return;
      const header = event.headers.get('X-Success-Message');
      let message = 'Opération effectuée avec succès.';
      if (header) {
        try {
          message = decodeURIComponent(header);
        } catch {
          message = header;
        }
      }
      toasts.show('success', message, 'api');
    }),
    catchError((error: unknown) => {
      if (!request.url.includes('/auth/browser/refresh')) toasts.show('error', errorMessage(error), 'api');
      return throwError(() => error);
    }),
  );
};
