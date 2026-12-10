import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { SessionService } from '../../features/auth/application/session.service';
import { isInternalApi } from './api-contract';
import { ClientPositionService } from './client-position.service';

/** Joint la position de la personne connectée à ses appels, pour le journal d’audit. */
export const clientPositionInterceptor: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionService);
  const positions = inject(ClientPositionService);
  if (!isInternalApi(request.url) || !session.accessToken()) return next(request);
  const position = positions.current();
  return next(position ? request.clone({ setHeaders: { 'X-Client-Position': position } }) : request);
};
