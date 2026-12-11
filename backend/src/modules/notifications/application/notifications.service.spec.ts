import { firstValueFrom } from 'rxjs';
import { NotificationsService } from './notifications.service';

describe('NotificationsService.stream', () => {
  it('contrôle la session avec la lecture légère des droits, pas le profil complet', async () => {
    const repository = { feed: jest.fn().mockResolvedValue({ items: [] }), mark: jest.fn() };
    const tokens = { verifyAccess: jest.fn().mockResolvedValue({ sub: 'user-1', sid: 'session-1', ver: 2 }) };
    const users = {
      findById: jest.fn(),
      findAccessById: jest.fn().mockResolvedValue({ id: 'user-1', status: 'ACTIVE', tokenVersion: 2 }),
    };
    const sessions = {
      findById: jest.fn().mockResolvedValue({
        id: 'session-1',
        userId: 'user-1',
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    };
    const service = new NotificationsService(repository, tokens as never, users as never, sessions as never);

    await expect(firstValueFrom(service.stream('user-1', 'Bearer jeton'))).resolves.toEqual({
      type: 'notifications',
      data: '{"items":[]}',
    });
    expect(users.findAccessById).toHaveBeenCalledWith('user-1');
    expect(users.findById).not.toHaveBeenCalled();
  });
});
