import { prismaConnectionErrorCode, runtimeDatabaseUrl } from './connection-errors';

describe('Connexion PostgreSQL', () => {
  it('reconnaît les erreurs de connexion pendant le démarrage et pendant une requête', () => {
    expect(prismaConnectionErrorCode({ errorCode: 'P1001' })).toBe('P1001');
    expect(prismaConnectionErrorCode({ code: 'P1001' })).toBe('P1001');
    expect(prismaConnectionErrorCode({ code: 'P2024' })).toBe('P2024');
    expect(prismaConnectionErrorCode({ code: 'P2002' })).toBeUndefined();
  });
  it('laisse à Neon quinze secondes pour établir la connexion', () => {
    const url = new URL(
      runtimeDatabaseUrl('postgresql://user:password@ep-test.neon.tech/db?sslmode=require')!,
    );
    expect(url.searchParams.get('connect_timeout')).toBe('15');
    expect(url.searchParams.get('sslmode')).toBe('require');
  });
  it('respecte une configuration explicite et les bases locales', () => {
    expect(
      new URL(
        runtimeDatabaseUrl('postgresql://user:password@ep-test.neon.tech/db?connect_timeout=30')!,
      ).searchParams.get('connect_timeout'),
    ).toBe('30');
    expect(
      new URL(runtimeDatabaseUrl('postgresql://user:password@localhost/db')!).searchParams.has(
        'connect_timeout',
      ),
    ).toBe(false);
    expect(runtimeDatabaseUrl(undefined)).toBeUndefined();
  });
});
