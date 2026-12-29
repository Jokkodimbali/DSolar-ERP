import 'reflect-metadata';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessGuard, REQUIRED_PERMISSIONS } from './access.guard';
import { ExpensesController } from '../../expenses/presentation/expenses.controller';
import { TreasuryController } from '../../treasury/presentation/treasury.controller';
import { SessionRepository, TokenService, UserRepository } from '../application/ports';

describe('AccessGuard', () => {
  const reflector = new Reflector();
  const tokens = { verifyAccess: jest.fn() };
  const users = { findAccessById: jest.fn() };
  const sessions = { findById: jest.fn() };
  const guard = new AccessGuard(
    reflector,
    tokens as unknown as TokenService,
    users as unknown as UserRepository,
    sessions as unknown as SessionRepository,
  );
  const request = { headers: { authorization: 'Bearer valid-token' }, identity: undefined as unknown };
  const handler = () => undefined;
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
    request.headers.authorization = 'Bearer valid-token';
    tokens.verifyAccess.mockResolvedValue({ sub: 'user-1', ver: 2, sid: 'session-1' });
    users.findAccessById.mockResolvedValue({
      id: 'user-1',
      status: 'ACTIVE',
      tokenVersion: 2,
      isAdmin: false,
      permissions: ['sales.read'],
    });
    sessions.findById.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    });
    Reflect.defineMetadata(REQUIRED_PERMISSIONS, ['sales.read'], handler);
  });

  it('accepte un utilisateur actif avec la permission requise', async () => {
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.identity).toEqual({ id: 'user-1', sessionId: 'session-1' });
  });

  it('charge en parallèle les droits de l’utilisateur et sa session', async () => {
    let finishUser!: (value: unknown) => void;
    let finishSession!: (value: unknown) => void;
    users.findAccessById.mockReturnValue(
      new Promise((resolve) => {
        finishUser = resolve;
      }),
    );
    sessions.findById.mockReturnValue(
      new Promise((resolve) => {
        finishSession = resolve;
      }),
    );

    const activation = guard.canActivate(context);
    await Promise.resolve();
    expect(users.findAccessById).toHaveBeenCalledWith('user-1');
    expect(sessions.findById).toHaveBeenCalledWith('session-1');
    finishUser({
      id: 'user-1',
      status: 'ACTIVE',
      tokenVersion: 2,
      isAdmin: false,
      permissions: ['sales.read'],
    });
    finishSession({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(activation).resolves.toBe(true);
  });

  it('refuse une permission manquante', async () => {
    Reflect.defineMetadata(REQUIRED_PERMISSIONS, ['sales.manage'], handler);
    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it.each([
    ['dépenses', ExpensesController],
    ['trésorerie', TreasuryController],
  ])('refuse les routes financières au commercial même avec sales.read : %s', async (_label, controller) => {
    const financialContext = {
      ...context,
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => handler,
      getClass: () => controller,
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(financialContext)).rejects.toThrow(ForbiddenException);
  });

  it('autorise le administrateur même si ses permissions explicites sont vides', async () => {
    Reflect.defineMetadata(
      REQUIRED_PERMISSIONS,
      [
        'users.manage',
        'stores.read',
        'stores.manage',
        'products.read',
        'products.manage',
        'inventory.read',
        'inventory.manage',
        'sales.read',
        'sales.manage',
      ],
      handler,
    );
    users.findAccessById.mockResolvedValue({
      id: 'user-1',
      status: 'ACTIVE',
      tokenVersion: 2,
      isAdmin: true,
      permissions: [],
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('refuse une session révoquée', async () => {
    users.findAccessById.mockResolvedValue({
      id: 'user-1',
      status: 'ACTIVE',
      tokenVersion: 3,
      isAdmin: false,
      permissions: ['sales.read'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it.each([
    { userId: 'user-1', revokedAt: new Date(), expiresAt: new Date(Date.now() + 60000) },
    { userId: 'another-user', revokedAt: null, expiresAt: new Date(Date.now() + 60000) },
    { userId: 'user-1', revokedAt: null, expiresAt: new Date(0) },
    null,
  ])('refuse une session absente, révoquée, expirée ou étrangère', async (session) => {
    sessions.findById.mockResolvedValue(session);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('refuse un ancien jeton sans identifiant de session', async () => {
    tokens.verifyAccess.mockResolvedValue({ sub: 'user-1', ver: 2 });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('refuse un utilisateur désactivé', async () => {
    users.findAccessById.mockResolvedValue({
      id: 'user-1',
      status: 'INACTIVE',
      tokenVersion: 2,
      isAdmin: false,
      permissions: ['sales.read'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it.each(['Bearer ', 'Bearer one two', 'Basic abc', 'Bearer one\ntwo'])(
    'refuse un en-tête Authorization malformé : %s',
    async (header) => {
      request.headers.authorization = header;
      await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
      expect(tokens.verifyAccess).not.toHaveBeenCalled();
    },
  );
});
