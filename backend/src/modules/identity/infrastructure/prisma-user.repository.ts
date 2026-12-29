import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { IdentityUser } from '../domain/identity.types';
import { ALL_STORE_ROLES, INTERNAL_PERMISSIONS, INTERNAL_ROLES } from '../domain/internal-permissions';
import { AccessUser, UserRepository } from '../application/ports';

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}
  findByEmail(email: string): Promise<IdentityUser | null> {
    return this.load({ email });
  }
  findById(id: string): Promise<IdentityUser | null> {
    return this.load({ id });
  }
  async findAccessById(id: string): Promise<AccessUser | null> {
    const users = await this.prisma.$queryRaw<AccessUser[]>(Prisma.sql`
      SELECT u.id::text AS id,
             u.status::text AS status,
             u."tokenVersion" AS "tokenVersion",
             COALESCE(bool_or(r.code = 'ADMIN'), false) AS "isAdmin",
             COALESCE(
               (array_agg(DISTINCT p.code) FILTER (WHERE p.code IS NOT NULL))::text[],
               ARRAY[]::text[]
             ) AS permissions
      FROM "User" AS u
      LEFT JOIN "UserRole" AS ur ON ur."userId" = u.id
      LEFT JOIN "Role" AS r ON r.id = ur."roleId" AND r.code IN (${Prisma.join([...INTERNAL_ROLES])})
      LEFT JOIN "RolePermission" AS rp ON rp."roleId" = r.id
      LEFT JOIN "Permission" AS p ON p.id = rp."permissionId"
      WHERE u.id = ${id}::uuid
      GROUP BY u.id, u.status, u."tokenVersion"
    `);
    const user = users[0];
    if (!user) return null;
    return user.isAdmin
      ? { ...user, permissions: [...new Set([...user.permissions, ...INTERNAL_PERMISSIONS])] }
      : user;
  }
  async updateProfile(
    id: string,
    sessionId: string,
    email: string,
    fullName: string,
    passwordHash: string | null,
    changedFields: string[],
  ): Promise<IdentityUser | null> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const result = await tx.user.updateMany({
          where: { id, status: 'ACTIVE' },
          data: { email, fullName, ...(passwordHash ? { passwordHash } : {}) },
        });
        if (result.count !== 1) return false;
        if (passwordHash) {
          await tx.refreshSession.updateMany({
            where: { userId: id, id: { not: sessionId }, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await tx.auditLog.create({
          data: {
            actorId: id,
            action: 'USER_PROFILE_UPDATED',
            entityType: 'User',
            entityId: id,
            payload: { fields: changedFields },
          },
        });
        return true;
      });
      return updated ? this.findById(id) : null;
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Cette adresse e-mail est déjà utilisée.');
      }
      throw error;
    }
  }
  async recordLogin(userId: string, action: 'SESSION_OPENED' | 'LOGIN_FAILED'): Promise<void> {
    await this.prisma.auditLog.create({
      data: { actorId: userId, action, entityType: 'User', entityId: userId },
    });
  }

  private async load(where: { id?: string; email?: string }): Promise<IdentityUser | null> {
    const u = await this.prisma.user.findFirst({
      where,
      include: {
        roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
        stores: true,
      },
    });
    if (!u) return null;
    const isAdmin = u.roles.some((x) => x.role.code === 'ADMIN');
    const seesAllStores = u.roles.some((x) => (ALL_STORE_ROLES as readonly string[]).includes(x.role.code));
    const storeIds = seesAllStores
      ? (await this.prisma.store.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })).map(
          (store) => store.id,
        )
      : u.stores.map((x) => x.storeId);
    return {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      passwordHash: u.passwordHash,
      status: u.status,
      tokenVersion: u.tokenVersion,
      permissions: [
        ...new Set([
          ...u.roles
            .filter((x) => (INTERNAL_ROLES as readonly string[]).includes(x.role.code))
            .flatMap((x) => x.role.permissions.map((y) => y.permission.code)),
          ...(isAdmin ? INTERNAL_PERMISSIONS : []),
        ]),
      ],
      storeIds,
    };
  }
}
