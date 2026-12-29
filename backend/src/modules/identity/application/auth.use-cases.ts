import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { IdentityUser, PublicIdentity, toPublicIdentity } from '../domain/identity.types';
import { weakPasswordReason } from '../domain/password-policy';
import {
  PASSWORD_SERVICE,
  PasswordService,
  SESSION_REPOSITORY,
  SessionRepository,
  TOKEN_SERVICE,
  TokenService,
  USER_REPOSITORY,
  UserRepository,
} from './ports';

export interface AuthResult {
  jetonAcces: string;
  jetonRenouvellement: string;
  utilisateur: PublicIdentity;
}
const unauthorized = () => new UnauthorizedException('Identifiants ou session invalides.');
const sessionExpiry = (): Date => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
// Argon2id with the same work factors as the password service. No account uses this hash.
const dummyPasswordHash =
  '$argon2id$v=19$m=65536,t=3,p=4$2V8CM4o5lLqmx/OEf3CpiA$AEcjUltqD0pv2TbEmqpIgCaVou+LMfHNaGz5DfnQNTU';

@Injectable()
export class AuthUseCases {
  private readonly logger = new Logger(AuthUseCases.name);

  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(PASSWORD_SERVICE) private readonly passwords: PasswordService,
    @Inject(TOKEN_SERVICE) private readonly tokens: TokenService,
  ) {}

  async login(email: string, password: string): Promise<AuthResult> {
    const user = await this.users.findByEmail(email.trim().toLowerCase());
    const active = user?.status === 'ACTIVE';
    const matches = await this.passwords.verify(
      active && user ? user.passwordHash : dummyPasswordHash,
      password,
    );
    if (!user || !active || !matches) {
      if (user) await this.journal(user.id, 'LOGIN_FAILED');
      throw unauthorized();
    }
    const sid = randomBytes(16).toString('hex');
    // Le refresh est signé avec l'identifiant de session créé en base.
    const expiry = sessionExpiry();
    const session = await this.sessions.create(user.id, sid, expiry);
    const result = await this.issueTokens(user, session.id, sid);
    await this.journal(user.id, 'SESSION_OPENED');
    return result;
  }

  /** Une panne du journal ne doit ni bloquer une connexion ni révéler l’existence d’un compte. */
  private async journal(userId: string, action: 'SESSION_OPENED' | 'LOGIN_FAILED'): Promise<void> {
    try {
      await this.users.recordLogin(userId, action);
    } catch {
      this.logger.error('Connexion non journalisée.');
    }
  }

  async refresh(refreshToken: string): Promise<AuthResult> {
    let claims;
    try {
      claims = await this.tokens.verifyRefresh(refreshToken);
    } catch {
      throw unauthorized();
    }
    if (claims.typ !== 'refresh') throw unauthorized();
    const session = await this.sessions.findById(claims.sid);
    const user = await this.users.findById(claims.sub);
    if (
      !session ||
      !user ||
      user.status !== 'ACTIVE' ||
      session.userId !== user.id ||
      session.revokedAt ||
      session.expiresAt <= new Date()
    )
      throw unauthorized();
    const oldHash = Buffer.from(session.tokenHash, 'hex');
    const incomingHash = Buffer.from(hashToken(refreshToken), 'hex');
    if (oldHash.length !== incomingHash.length || !timingSafeEqual(oldHash, incomingHash)) {
      await this.sessions.revokeAllForUser(user.id);
      throw unauthorized();
    }
    const nextRefresh = await this.tokens.signRefresh({
      sub: user.id,
      sid: session.id,
      typ: 'refresh',
      jti: randomBytes(16).toString('hex'),
    });
    // Le JWT signé peut être identique à la seconde près : ajouter un identifiant de jeton côté service.
    const updated = await this.sessions.rotate(
      session.id,
      session.tokenHash,
      hashToken(nextRefresh),
      sessionExpiry(),
    );
    if (!updated) throw unauthorized();
    const access = await this.tokens.signAccess({
      sub: user.id,
      ver: user.tokenVersion,
      sid: session.id,
      typ: 'access',
    });
    return { jetonAcces: access, jetonRenouvellement: nextRefresh, utilisateur: toPublicIdentity(user) };
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    let claims;
    try {
      claims = await this.tokens.verifyRefresh(refreshToken);
    } catch {
      // Un jeton invalide ne désigne aucune session authentifiée à révoquer.
      return { message: 'Déconnexion effectuée.' };
    }
    // Une panne de la base ne doit jamais être annoncée comme une révocation réussie.
    await this.sessions.revokeIfHash(claims.sid, hashToken(refreshToken));
    return { message: 'Déconnexion effectuée.' };
  }

  async me(id: string): Promise<PublicIdentity> {
    const user = await this.users.findById(id);
    if (!user || user.status !== 'ACTIVE') throw unauthorized();
    return toPublicIdentity(user);
  }

  async updateMe(
    id: string,
    sessionId: string,
    input: {
      email: string;
      fullName: string;
      currentPassword: string;
      newPassword?: string;
      confirmNewPassword?: string;
    },
  ): Promise<PublicIdentity> {
    const user = await this.users.findById(id);
    if (!user || user.status !== 'ACTIVE') throw unauthorized();
    if (!(await this.passwords.verify(user.passwordHash, input.currentPassword))) {
      throw new ForbiddenException('Le mot de passe actuel est incorrect.');
    }
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    if (fullName.length < 2 || fullName.length > 180) {
      throw new BadRequestException('Le nom complet doit contenir entre 2 et 180 caractères.');
    }
    let passwordHash: string | null = null;
    if (input.newPassword !== undefined || input.confirmNewPassword !== undefined) {
      if (!input.newPassword || !input.confirmNewPassword) {
        throw new BadRequestException('Saisissez et confirmez le nouveau mot de passe.');
      }
      if (input.newPassword !== input.confirmNewPassword) {
        throw new BadRequestException('La confirmation du nouveau mot de passe ne correspond pas.');
      }
      if (input.newPassword.length < 12) {
        throw new BadRequestException('Le nouveau mot de passe doit contenir au moins 12 caractères.');
      }
      const weak = weakPasswordReason(input.newPassword, { email, fullName });
      if (weak) throw new BadRequestException(weak);
      if (await this.passwords.verify(user.passwordHash, input.newPassword)) {
        throw new BadRequestException('Le nouveau mot de passe doit être différent de l’ancien.');
      }
      passwordHash = await this.passwords.hash(input.newPassword);
    }
    if (email === user.email && fullName === user.fullName && passwordHash === null)
      return toPublicIdentity(user);
    const changedFields = [
      ...(email !== user.email ? ['email'] : []),
      ...(fullName !== user.fullName ? ['fullName'] : []),
      ...(passwordHash ? ['password'] : []),
    ];
    const updated = await this.users.updateProfile(
      id,
      sessionId,
      email,
      fullName,
      passwordHash,
      changedFields,
    );
    if (!updated || updated.status !== 'ACTIVE') throw unauthorized();
    return toPublicIdentity(updated);
  }

  private async issueTokens(
    user: IdentityUser,
    sessionId: string,
    sessionSecret: string,
  ): Promise<AuthResult> {
    const access = await this.tokens.signAccess({
      sub: user.id,
      ver: user.tokenVersion,
      sid: sessionId,
      typ: 'access',
    });
    const refresh = await this.tokens.signRefresh({
      sub: user.id,
      sid: sessionId,
      typ: 'refresh',
      jti: randomBytes(16).toString('hex'),
    });
    const updated = await this.sessions.rotate(sessionId, sessionSecret, hashToken(refresh), sessionExpiry());
    if (!updated) throw unauthorized();
    return { jetonAcces: access, jetonRenouvellement: refresh, utilisateur: toPublicIdentity(user) };
  }
}
