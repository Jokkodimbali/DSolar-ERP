import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  const previousRestrictedRole = process.env.DB_REQUIRE_RESTRICTED_ROLE;

  beforeEach(() => {
    process.env.DB_REQUIRE_RESTRICTED_ROLE = 'false';
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (previousRestrictedRole === undefined) delete process.env.DB_REQUIRE_RESTRICTED_ROLE;
    else process.env.DB_REQUIRE_RESTRICTED_ROLE = previousRestrictedRole;
  });

  it('réessaie les indisponibilités réseau temporaires puis démarre si la base répond', async () => {
    const prisma = new PrismaService();
    const connect = jest
      .spyOn(prisma, '$connect')
      .mockRejectedValueOnce({ errorCode: 'P1001' })
      .mockRejectedValueOnce({ errorCode: 'P1002' })
      .mockResolvedValue(undefined);

    const initialization = prisma.onModuleInit();
    await jest.advanceTimersByTimeAsync(1_500);

    await expect(initialization).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(3);
  });

  it('échoue immédiatement pour une erreur non liée à la disponibilité réseau', async () => {
    const prisma = new PrismaService();
    const connectionError = { errorCode: 'P1000' };
    const connect = jest.spyOn(prisma, '$connect').mockRejectedValue(connectionError);

    await expect(prisma.onModuleInit()).rejects.toBe(connectionError);
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
