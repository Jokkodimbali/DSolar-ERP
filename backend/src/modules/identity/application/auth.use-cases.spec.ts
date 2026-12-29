import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthUseCases } from './auth.use-cases';
import { PasswordService, SessionRepository, TokenService, UserRepository } from './ports';

describe('AuthUseCases', () => {
  const users = {
    findByEmail: jest.fn(),
    findById: jest.fn(),
    findAccessById: jest.fn(),
    updateProfile: jest.fn(),
    recordLogin: jest.fn(),
  } as jest.Mocked<UserRepository>;
  const sessions = {
    create: jest.fn(),
    findById: jest.fn(),
    rotate: jest.fn(),
    revoke: jest.fn(),
    revokeIfHash: jest.fn(),
    revokeAllForUser: jest.fn(),
  } as jest.Mocked<SessionRepository>;
  const passwords = { verify: jest.fn(), hash: jest.fn() } as jest.Mocked<PasswordService>;
  const tokens = {
    signAccess: jest.fn(),
    signRefresh: jest.fn(),
    verifyAccess: jest.fn(),
    verifyRefresh: jest.fn(),
  } as jest.Mocked<TokenService>;
  const useCases = new AuthUseCases(users, sessions, passwords, tokens);
  beforeEach(() => jest.resetAllMocks());
  it('journalise l’échec sur un compte existant, sans bloquer si le journal est en panne', async () => {
    users.findByEmail.mockResolvedValue({
      id: 'u',
      email: 'a@b.sn',
      fullName: 'Test',
      passwordHash: 'hash',
      status: 'ACTIVE',
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    });
    passwords.verify.mockResolvedValue(false);
    users.recordLogin.mockRejectedValue(new Error('journal indisponible'));
    await expect(useCases.login('a@b.sn', 'faux')).rejects.toThrow(UnauthorizedException);
    expect(users.recordLogin).toHaveBeenCalledWith('u', 'LOGIN_FAILED');
  });
  it('refuse un utilisateur inconnu', async () => {
    users.findByEmail.mockResolvedValue(null);
    await expect(useCases.login('inconnu@exemple.sn', 'motdepasse')).rejects.toThrow(UnauthorizedException);
    expect(passwords.verify).toHaveBeenCalledWith(expect.stringMatching(/^\$argon2id\$/), 'motdepasse');
    expect(sessions.create).not.toHaveBeenCalled();
  });
  it('refuse un compte désactivé', async () => {
    users.findByEmail.mockResolvedValue({
      id: 'u',
      email: 'a@b.sn',
      fullName: 'Test',
      passwordHash: 'hash',
      status: 'DISABLED',
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    });
    await expect(useCases.login('a@b.sn', 'secret')).rejects.toThrow(UnauthorizedException);
    expect(passwords.verify).toHaveBeenCalledWith(expect.stringMatching(/^\$argon2id\$/), 'secret');
    expect(sessions.create).not.toHaveBeenCalled();
  });
  it('ne crée jamais de session si le hash factice correspond', async () => {
    users.findByEmail.mockResolvedValue(null);
    passwords.verify.mockResolvedValue(true);
    await expect(useCases.login('inconnu@exemple.sn', 'secret')).rejects.toThrow(UnauthorizedException);
    expect(sessions.create).not.toHaveBeenCalled();
  });
  it('ne confirme pas une déconnexion lorsque la révocation en base échoue', async () => {
    tokens.verifyRefresh.mockResolvedValue({ sub: 'user-1', sid: 'session-1', typ: 'refresh' });
    sessions.revokeIfHash.mockRejectedValue(new Error('Database unavailable'));
    await expect(useCases.logout('token-valide')).rejects.toThrow('Database unavailable');
  });
  it('reste idempotent avec un jeton invalide', async () => {
    tokens.verifyRefresh.mockRejectedValue(new Error('Invalid token'));
    await expect(useCases.logout('invalid')).resolves.toEqual({ message: 'Déconnexion effectuée.' });
    expect(sessions.revokeIfHash).not.toHaveBeenCalled();
  });
  it('révoque uniquement le refresh token correspondant lors de la déconnexion', async () => {
    tokens.verifyRefresh.mockResolvedValue({ sub: 'user-1', sid: 'session-1', typ: 'refresh' });
    sessions.revokeIfHash.mockResolvedValue(undefined);
    await expect(useCases.logout('ancien-token')).resolves.toEqual({ message: 'Déconnexion effectuée.' });
    expect(sessions.revokeIfHash).toHaveBeenCalledWith('session-1', expect.stringMatching(/^[a-f0-9]{64}$/));
    expect(sessions.revoke).not.toHaveBeenCalled();
  });

  it('met à jour uniquement les informations personnelles après vérification du mot de passe actuel', async () => {
    const user = {
      id: 'user-1',
      email: 'old@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'password-hash',
      status: 'ACTIVE' as const,
      tokenVersion: 0,
      permissions: ['sales.read'],
      storeIds: ['store-1'],
    };
    users.findById.mockResolvedValueOnce(user);
    passwords.verify.mockResolvedValue(true);
    users.updateProfile.mockResolvedValue({
      ...user,
      email: 'awa@example.sn',
      fullName: 'Awa Fall',
    });

    await expect(
      useCases.updateMe('user-1', 'session-1', {
        email: ' AWA@EXAMPLE.SN ',
        fullName: ' Awa Fall ',
        currentPassword: 'current-password',
      }),
    ).resolves.toEqual({
      id: 'user-1',
      email: 'awa@example.sn',
      nomComplet: 'Awa Fall',
      permissions: ['sales.read'],
      magasinsAutorises: ['store-1'],
    });
    expect(passwords.verify).toHaveBeenCalledWith('password-hash', 'current-password');
    expect(users.updateProfile).toHaveBeenCalledWith(
      'user-1',
      'session-1',
      'awa@example.sn',
      'Awa Fall',
      null,
      ['email', 'fullName'],
    );
  });

  it('refuse la modification du profil avec un mot de passe actuel incorrect', async () => {
    users.findById.mockResolvedValue({
      id: 'user-1',
      email: 'awa@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'password-hash',
      status: 'ACTIVE',
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    });
    passwords.verify.mockResolvedValue(false);

    await expect(
      useCases.updateMe('user-1', 'session-1', {
        email: 'awa@example.sn',
        fullName: 'Awa Fall',
        currentPassword: 'wrong-password',
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(users.updateProfile).not.toHaveBeenCalled();
  });

  it('change le mot de passe et demande la révocation des autres sessions', async () => {
    const user = {
      id: 'user-1',
      email: 'awa@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'old-hash',
      status: 'ACTIVE' as const,
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    };
    users.findById.mockResolvedValue(user);
    passwords.verify.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    passwords.hash.mockResolvedValue('new-hash');
    users.updateProfile.mockResolvedValue({ ...user, passwordHash: 'new-hash' });

    await expect(
      useCases.updateMe('user-1', 'current-session', {
        email: user.email,
        fullName: user.fullName,
        currentPassword: 'old-password',
        newPassword: 'Baobab-Pluie-Rouge-42',
        confirmNewPassword: 'Baobab-Pluie-Rouge-42',
      }),
    ).resolves.toMatchObject({ id: 'user-1', email: user.email });
    expect(passwords.hash).toHaveBeenCalledWith('Baobab-Pluie-Rouge-42');
    expect(users.updateProfile).toHaveBeenCalledWith(
      'user-1',
      'current-session',
      user.email,
      user.fullName,
      'new-hash',
      ['password'],
    );
  });

  it('refuse une confirmation de mot de passe différente', async () => {
    users.findById.mockResolvedValue({
      id: 'user-1',
      email: 'awa@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'old-hash',
      status: 'ACTIVE',
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    });
    passwords.verify.mockResolvedValue(true);

    await expect(
      useCases.updateMe('user-1', 'session-1', {
        email: 'awa@example.sn',
        fullName: 'Awa Ndiaye',
        currentPassword: 'old-password',
        newPassword: 'Baobab-Pluie-Rouge-42',
        confirmNewPassword: 'Baobab-Pluie-Rouge-43',
      }),
    ).rejects.toThrow('La confirmation du nouveau mot de passe ne correspond pas.');
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(users.updateProfile).not.toHaveBeenCalled();
  });

  it('refuse un nouveau mot de passe trop court même si le cas d’usage est appelé directement', async () => {
    users.findById.mockResolvedValue({
      id: 'user-1',
      email: 'awa@example.sn',
      fullName: 'Awa Ndiaye',
      passwordHash: 'old-hash',
      status: 'ACTIVE',
      tokenVersion: 0,
      permissions: [],
      storeIds: [],
    });
    passwords.verify.mockResolvedValue(true);

    await expect(
      useCases.updateMe('user-1', 'session-1', {
        email: 'awa@example.sn',
        fullName: 'Awa Ndiaye',
        currentPassword: 'old-password',
        newPassword: 'faible12',
        confirmNewPassword: 'faible12',
      }),
    ).rejects.toThrow('Le nouveau mot de passe doit contenir au moins 12 caractères.');
    expect(passwords.hash).not.toHaveBeenCalled();
    expect(users.updateProfile).not.toHaveBeenCalled();
  });
});
