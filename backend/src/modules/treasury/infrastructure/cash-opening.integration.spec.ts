import { randomUUID } from 'node:crypto';
import { assertLocalIntegrationDatabase } from '../../../infrastructure/prisma/local-integration-database';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { TreasuryRepository } from './treasury.repository';

const integration = process.env.TREASURY_INTEGRATION === '1' ? describe : describe.skip;

integration('Ouverture de caisse PostgreSQL', () => {
  it('reprend le montant compté à la fermeture, sauf motif écrit', async () => {
    assertLocalIntegrationDatabase(process.env);
    const prisma = new PrismaService();
    const suffix = randomUUID().slice(0, 8);
    try {
      const admin = await prisma.user.create({
        data: {
          email: suffix + '-cash@example.test',
          fullName: 'Admin caisse',
          passwordHash: 'test',
          roles: {
            create: {
              role: {
                connectOrCreate: {
                  where: { code: 'ADMIN' },
                  create: { code: 'ADMIN', name: 'Administrateur' },
                },
              },
            },
          },
        },
      });
      const store = await prisma.store.create({ data: { code: 'CASH-' + suffix, name: 'Magasin caisse' } });
      const treasury = new TreasuryRepository(prisma);
      const register = await prisma.cashRegister.create({
        data: { storeId: store.id, name: 'Caisse ' + suffix },
      });
      const listed = async () =>
        (await treasury.list(admin.id)).find((item) => item.id === register.id)!.lastCounted;
      expect(await listed()).toBeNull();
      // Première ouverture : aucun comptage antérieur à reprendre.
      const first = await treasury.open(register.id, '1000', admin.id);
      await treasury.close(first.id, '2600', admin.id);
      expect(await listed()).toBe('2600.00');
      await expect(treasury.open(register.id, '100', admin.id)).rejects.toThrow('montant compté');
      await expect(treasury.open(register.id, '100', admin.id, 'banque')).rejects.toThrow('montant compté');
      const second = await treasury.open(register.id, '100', admin.id, 'Dépôt de 2500 FCFA en banque');
      const trace = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'CASH_SESSION_OPENED', entityId: second.id },
      });
      expect(trace.payload).toMatchObject({
        opening: '100.00',
        previousCounted: '2600.00',
        reason: 'Dépôt de 2500 FCFA en banque',
      });
      await treasury.close(second.id, '100', admin.id);
      await expect(treasury.open(register.id, '100', admin.id)).resolves.toMatchObject({
        registerId: register.id,
      });
    } finally {
      await prisma.$disconnect();
    }
  });
});
