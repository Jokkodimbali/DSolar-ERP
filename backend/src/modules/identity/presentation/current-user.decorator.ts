import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
export interface AuthenticatedRequest extends Request {
  identity?: { id: string; sessionId: string };
  /** Lu par `CostVisibilityInterceptor`. */
  seesCosts?: boolean;
}
export const CurrentUserId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.identity) throw new Error('Utilisateur authentifié manquant.');
  return request.identity.id;
});

export const CurrentSessionId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!request.identity) throw new Error('Session authentifiée manquante.');
  return request.identity.sessionId;
});
