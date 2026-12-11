import { assertLocalIntegrationDatabase } from './local-integration-database';
import { PrismaService } from './prisma.service';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Durée des transactions', () => {
  it('laisse aboutir un enregistrement qui dépasse les 5 secondes par défaut de Prisma', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    try {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_sleep(5.5)`;
          return tx.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
        }),
      ).resolves.toEqual([{ ok: 1 }]);
    } finally {
      await prisma.$disconnect();
    }
  }, 30_000);
});
