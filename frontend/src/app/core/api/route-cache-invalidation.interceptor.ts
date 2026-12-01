import { HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { isInternalApi } from './api-contract';
import { DetachedPageCacheService } from '../routing/detached-page-cache.service';

export const routeCacheInvalidationInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isInternalApi(request.url) || ['GET', 'HEAD', 'OPTIONS'].includes(request.method))
    return next(request);

  const pages = inject(DetachedPageCacheService);
  return next(request).pipe(
    tap((event) => {
      if (event instanceof HttpResponse && event.ok) pages.clear();
    }),
  );
};
