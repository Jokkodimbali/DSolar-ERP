import { Prisma } from '@prisma/client';
import { retryWriteConflict } from './retry-write-conflict';

const conflict = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('conflit', { code, clientVersion: 'test' });

describe('retryWriteConflict', () => {
  it('relance la transaction rejetée par un conflit d’écriture', async () => {
    const work = jest.fn().mockRejectedValueOnce(conflict('P2034')).mockResolvedValue('vendu');
    await expect(retryWriteConflict(work)).resolves.toBe('vendu');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it.each(['40001', '40P01'])('relance aussi un verrou SQL perdu (%s)', async (code) => {
    const lost = new Prisma.PrismaClientKnownRequestError('verrou perdu', {
      code: 'P2010',
      clientVersion: 'test',
      meta: { code },
    });
    const work = jest.fn().mockRejectedValueOnce(lost).mockResolvedValue('vendu');
    await expect(retryWriteConflict(work)).resolves.toBe('vendu');
  });

  it('relance un interblocage que Prisma remonte sans code', async () => {
    const deadlock = new Prisma.PrismaClientUnknownRequestError(
      'ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "40P01", message: "deadlock detected" }) })',
      { clientVersion: 'test' },
    );
    const work = jest.fn().mockRejectedValueOnce(deadlock).mockResolvedValue('vendu');
    await expect(retryWriteConflict(work)).resolves.toBe('vendu');
  });

  it('laisse à l’autre écriture le temps de finir avant de réessayer', async () => {
    const times: number[] = [];
    const work = jest.fn().mockImplementation(() => {
      times.push(Date.now());
      return times.length < 4 ? Promise.reject(conflict('P2034')) : Promise.resolve('vendu');
    });
    await expect(retryWriteConflict(work)).resolves.toBe('vendu');
    expect(times[3]! - times[0]!).toBeGreaterThanOrEqual(200);
  });

  it('abandonne après six essais', async () => {
    const work = jest.fn().mockRejectedValue(conflict('P2034'));
    await expect(retryWriteConflict(work)).rejects.toMatchObject({ code: 'P2034' });
    expect(work).toHaveBeenCalledTimes(6);
  });

  it('ne relance aucune autre erreur', async () => {
    const work = jest.fn().mockRejectedValue(conflict('P2002'));
    await expect(retryWriteConflict(work)).rejects.toMatchObject({ code: 'P2002' });
    expect(work).toHaveBeenCalledTimes(1);
  });
});
