import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SetMetadata } from '@nestjs/common';
import {
  SESSION_REPOSITORY,
  SessionRepository,
  TOKEN_SERVICE,
  TokenService,
  USER_REPOSITORY,
  UserRepository,
} from '../application/ports';
import { AuthenticatedRequest } from './current-user.decorator';

export const REQUIRED_PERMISSIONS = 'required_permissions';
export const REQUIRED_ANY_PERMISSIONS = 'required_any_permissions';
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);
export const RequireAnyPermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_ANY_PERMISSIONS, permissions);
export const REQUIRED_ADMIN = 'required_admin';
/** Corrections financières : seul l’administrateur, quelles que soient les autres permissions. */
export const RequireAdmin = () => SetMetadata(REQUIRED_ADMIN, true);
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (typeof header !== 'string' || header.length > 4103 || !/^Bearer [^\s]+$/.test(header)) {
      throw new UnauthorizedException('Authentification requise.');
    }
    let claims;
    try {
      claims = await this.tokens.verifyAccess(header.slice(7));
    } catch {
      throw new UnauthorizedException('Jeton expiré ou invalide.');
    }
    if (!claims.sid) throw new UnauthorizedException('Session invalide.');
    const [user, session] = await Promise.all([
      this.users.findAccessById(claims.sub),
      this.sessions.findById(claims.sid),
    ]);
    if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== claims.ver)
      throw new UnauthorizedException('Compte ou session invalide.');
    if (!session || session.userId !== user.id || session.revokedAt || session.expiresAt <= new Date())
      throw new UnauthorizedException('Session expirée ou révoquée.');
    const required =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const requiredAny =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_ANY_PERMISSIONS, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const missingRequired = !required.every((permission) => user.permissions.includes(permission));
    const missingAny =
      requiredAny.length > 0 && !requiredAny.some((permission) => user.permissions.includes(permission));
    const adminOnly = this.reflector.getAllAndOverride<boolean>(REQUIRED_ADMIN, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!user.isAdmin && (adminOnly || missingRequired || missingAny)) {
      throw new ForbiddenException('Accès non autorisé.');
    }
    request.identity = { id: user.id, sessionId: session.id };
    request.seesCosts = user.isAdmin || user.permissions.includes('inventory.manage');
    return true;
  }
}
