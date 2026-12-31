import { weakPasswordReason } from '../domain/password-policy';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PASSWORD_SERVICE, PasswordService } from './ports';
import { USER_MANAGEMENT_REPOSITORY, UserManagementRepository, ManagedUser } from './user-management.port';
import { PublicIdentity } from '../domain/identity.types';
import { INTERNAL_ROLES } from '../domain/internal-permissions';

export interface CreateUserCommand {
  email: string;
  fullName: string;
  password: string;
  roleCodes: string[];
  storeIds: string[];
}
@Injectable()
export class UserManagementService {
  constructor(
    @Inject(USER_MANAGEMENT_REPOSITORY) private readonly users: UserManagementRepository,
    @Inject(PASSWORD_SERVICE) private readonly passwords: PasswordService,
  ) {}
  list(): Promise<ManagedUser[]> {
    return this.users.list();
  }
  async create(command: CreateUserCommand, actorId?: string): Promise<PublicIdentity> {
    if (
      typeof command.password !== 'string' ||
      command.password.length < 12 ||
      command.password.length > 1024
    )
      throw new BadRequestException('Le mot de passe doit contenir entre 12 et 1 024 caractères.');
    const email = command.email.trim().toLowerCase();
    const weak = weakPasswordReason(command.password, { email, fullName: command.fullName });
    if (weak) throw new BadRequestException(weak);
    if (await this.users.emailExists(email))
      throw new ConflictException('Cette adresse e-mail est déjà utilisée.');
    await this.validateAccess(command.roleCodes, command.storeIds);
    const passwordHash = await this.passwords.hash(command.password);
    return this.users.create(
      {
        email,
        fullName: command.fullName.trim(),
        passwordHash,
        roleCodes: [...new Set(command.roleCodes)],
        storeIds: [...new Set(command.storeIds)],
      },
      actorId,
    );
  }
  async resetPassword(id: string, password: string, actorId: string): Promise<void> {
    if (typeof password !== 'string' || password.length < 12 || password.length > 1024)
      throw new BadRequestException('Le mot de passe doit contenir entre 12 et 1 024 caractères.');
    const target = await this.users.passwordResetTarget(id);
    if (!target) throw new NotFoundException('Utilisateur introuvable.');
    if (target.status !== 'ACTIVE')
      throw new BadRequestException('Réactivez le compte avant de modifier son mot de passe.');
    const weak = weakPasswordReason(password, { email: target.email, fullName: target.fullName });
    if (weak) throw new BadRequestException(weak);
    if (await this.passwords.verify(target.passwordHash, password))
      throw new BadRequestException('Choisissez un mot de passe différent de l’ancien.');
    const result = await this.users.resetPassword(id, await this.passwords.hash(password), actorId);
    if (result === 'not_found') throw new NotFoundException('Utilisateur introuvable.');
    if (result === 'disabled')
      throw new BadRequestException('Réactivez le compte avant de modifier son mot de passe.');
  }
  async disable(id: string, actorId?: string): Promise<void> {
    const result = await this.users.disableUnlessLastAdmin(id, actorId);
    if (result === 'not_found') throw new NotFoundException('Utilisateur introuvable.');
    if (result === 'last_admin')
      throw new ForbiddenException('Impossible de désactiver le dernier administrateur actif.');
  }
  async enable(id: string, actorId?: string): Promise<void> {
    const result = await this.users.enable(id, actorId);
    if (result === 'not_found') throw new NotFoundException('Utilisateur introuvable.');
  }
  async replaceAccess(
    id: string,
    roleCodes: string[],
    storeIds: string[],
    actorId?: string,
  ): Promise<PublicIdentity> {
    await this.validateAccess(roleCodes, storeIds);
    const result = await this.users.replaceAccessUnlessLastAdmin(
      id,
      [...new Set(roleCodes)],
      [...new Set(storeIds)],
      actorId,
    );
    if (result === 'last_admin')
      throw new ForbiddenException('Le dernier administrateur actif doit conserver son rôle.');
    if (!result) throw new NotFoundException('Utilisateur introuvable.');
    return result;
  }
  private async validateAccess(roles: string[], stores: string[]): Promise<void> {
    const permittedRoles = new Set<string>(INTERNAL_ROLES);
    if (roles.some((role) => !permittedRoles.has(role)) || new Set(roles).size !== 1) {
      throw new BadRequestException('Choisissez un seul rôle : administrateur, magasinier ou commercial.');
    }
    if (roles.length === 0 || !(await this.users.rolesExist([...new Set(roles)])))
      throw new BadRequestException('Un ou plusieurs rôles sont invalides.');
    if (!(await this.users.activeStoresExist([...new Set(stores)])))
      throw new BadRequestException('Un ou plusieurs magasins sont invalides ou inactifs.');
  }
}
