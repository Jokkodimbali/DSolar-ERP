import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AccountingRepository } from './accounting.repository';

describe('Cohérence des échecs de comptabilisation automatique', () => {
  const item = {
    periodId: 'period',
    actorId: 'admin',
    revision: 2,
    type: 'INVOICE' as const,
    id: 'invoice',
  };
  const systemAccounts = [
    ['101000', 'Capital social', 'EQUITY'],
    ['311000', 'Stocks de marchandises', 'ASSET'],
    ['401000', 'Fournisseurs', 'LIABILITY'],
    ['411000', 'Clients', 'ASSET'],
    ['445600', 'TVA déductible', 'ASSET'],
    ['445700', 'TVA collectée', 'LIABILITY'],
    ['471000', 'Débiteurs et créditeurs divers (attente)', null],
    ['511000', 'Valeurs à encaisser', 'ASSET'],
    ['521000', 'Banque', 'ASSET'],
    ['552000', 'Monnaie électronique', 'ASSET'],
    ['571000', 'Caisse', 'ASSET'],
    ['601000', 'Achats de marchandises', 'EXPENSE'],
    ['603100', 'Variation des stocks de marchandises', 'EXPENSE'],
    ['605500', 'Fournitures non stockables', 'EXPENSE'],
    ['605900', 'Eau, électricité et énergie', 'EXPENSE'],
    ['618100', 'Transports et déplacements', 'EXPENSE'],
    ['624300', 'Entretien et maintenance', 'EXPENSE'],
    ['658800', 'Autres charges diverses', 'EXPENSE'],
    ['701000', 'Ventes de marchandises', 'REVENUE'],
    ['758800', 'Autres produits divers (écarts de caisse)', 'REVENUE'],
    ...[
      '622200',
      '622800',
      '625800',
      '627800',
      '631800',
      '632400',
      '641200',
      '646200',
      '647800',
      '648000',
      '661100',
    ].map((code) => [code, 'Compte de charge ' + code, 'EXPENSE'] as const),
  ] as const;
  const tx = {
    user: { findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    ledgerAccount: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      findMany: jest.fn(),
      createMany: jest.fn(),
    },
    ledgerAccountClassification: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
    },
    ledgerJournal: { findUnique: jest.fn(), findMany: jest.fn(), upsert: jest.fn(), createMany: jest.fn() },
    ledgerPostingRule: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      createMany: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    expenseCategory: { findMany: jest.fn() },
    ledgerLine: { count: jest.fn(), findMany: jest.fn() },
    ledgerAutomation: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    ledgerPeriod: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
    },
    stockOpeningValuationBatch: { findFirst: jest.fn() },
    ledgerEntry: { findUnique: jest.fn(), count: jest.fn() },
    ledgerAutomationFailure: { findMany: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    companySettings: { findFirst: jest.fn() },
    auditLog: { create: jest.fn(), createMany: jest.fn() },
  };
  const transaction = jest.fn((work: (client: typeof tx) => Promise<unknown>) => work(tx));
  const prisma = {
    $queryRaw: jest.fn(),
    user: { findFirst: jest.fn() },
    ledgerPeriod: { findMany: jest.fn() },
    companySettings: { findFirst: jest.fn() },
    $transaction: transaction,
  };
  const repo = new AccountingRepository(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$queryRaw.mockReset().mockResolvedValueOnce([]).mockResolvedValue([item]);
    prisma.user.findFirst.mockResolvedValue({ id: item.actorId });
    prisma.ledgerPeriod.findMany.mockResolvedValue([]);
    prisma.companySettings.findFirst.mockResolvedValue({ timeZone: 'Africa/Dakar' });
    tx.companySettings.findFirst.mockResolvedValue({ timeZone: 'Africa/Dakar' });
    tx.ledgerAccount.findUnique.mockResolvedValue(null);
    tx.ledgerAccount.upsert.mockImplementation(({ create }: { create: { code: string; name: string } }) =>
      Promise.resolve({ ...create, id: 'account-' + create.code }),
    );
    tx.ledgerAccount.findMany.mockResolvedValue(
      systemAccounts.map(([code, name]) => ({ id: 'account-' + code, code, name })),
    );
    tx.ledgerAccount.createMany.mockResolvedValue({ count: 0 });
    tx.ledgerAccountClassification.findUnique.mockResolvedValue(null);
    tx.ledgerAccountClassification.findMany.mockResolvedValue(
      systemAccounts
        .filter(([, , category]) => category !== null)
        .map(([code, , category]) => ({ accountId: 'account-' + code, category })),
    );
    tx.ledgerAccountClassification.create.mockResolvedValue({});
    tx.ledgerAccountClassification.createMany.mockResolvedValue({ count: 0 });
    tx.ledgerAccountClassification.update.mockResolvedValue({});
    tx.ledgerJournal.findUnique.mockResolvedValue(null);
    tx.ledgerJournal.findMany.mockResolvedValue(
      [
        { code: 'AC', name: 'Achats' },
        { code: 'BQ', name: 'Banque et moyens de paiement' },
        { code: 'CA', name: 'Caisse' },
        { code: 'OD', name: 'Opérations diverses' },
        { code: 'VE', name: 'Ventes' },
      ].map((journal) => ({ ...journal, id: 'journal-' + journal.code })),
    );
    tx.ledgerJournal.createMany.mockResolvedValue({ count: 0 });
    tx.ledgerJournal.upsert.mockImplementation(({ create }: { create: { code: string; name: string } }) =>
      Promise.resolve({ ...create, id: 'journal-' + create.code }),
    );
    tx.ledgerPostingRule.findUnique.mockResolvedValue(null);
    tx.ledgerPostingRule.findMany.mockResolvedValue([]);
    tx.ledgerPostingRule.upsert.mockResolvedValue({});
    tx.ledgerPostingRule.createMany.mockResolvedValue({ count: 0 });
    tx.ledgerPostingRule.update.mockResolvedValue({});
    tx.ledgerPostingRule.deleteMany.mockResolvedValue({ count: 0 });
    tx.expenseCategory.findMany.mockResolvedValue([]);
    tx.ledgerLine.count.mockResolvedValue(0);
    tx.ledgerLine.findMany.mockResolvedValue([]);
    tx.ledgerPeriod.findFirst.mockResolvedValue({ id: item.periodId });
    tx.ledgerPeriod.findMany.mockResolvedValue([]);
    tx.ledgerPeriod.count.mockResolvedValue(0);
    tx.ledgerPeriod.create.mockResolvedValue({ id: 'new-period' });
    tx.user.findFirst.mockResolvedValue({ id: item.actorId });
    tx.ledgerAutomation.findUnique.mockResolvedValue({
      enabled: true,
      revision: item.revision,
      actorId: item.actorId,
    });
    tx.ledgerPeriod.findUnique.mockResolvedValue({ id: item.periodId, closedAt: null });
    tx.stockOpeningValuationBatch.findFirst.mockResolvedValue(null);
    tx.ledgerEntry.findUnique.mockResolvedValue(null);
    tx.ledgerEntry.count.mockResolvedValue(0);
    tx.ledgerAutomationFailure.findMany.mockResolvedValue([]);
    tx.auditLog.createMany.mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renvoie l’espace comptable depuis un instantané unique et réutilise les comptes agrégés', async () => {
    tx.ledgerPeriod.findMany.mockResolvedValue([
      {
        id: item.periodId,
        name: 'Exercice comptable',
        startsAt: new Date('2026-01-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
        closedAt: null,
      },
    ]);
    tx.$queryRaw.mockImplementation((query: TemplateStringsArray | { sql?: string }) => {
      const sql =
        'sql' in query
          ? ((query as { sql?: string }).sql ?? '')
          : Array.from(query as TemplateStringsArray).join('');
      if (sql.includes('SELECT a.id'))
        return Promise.resolve([
          {
            accountId: 'account-411000',
            code: '411000',
            name: 'Clients',
            category: 'ASSET',
            openingDebit: '0',
            openingCredit: '0',
            periodDebit: '0',
            periodCredit: '0',
          },
        ]);
      if (sql.includes('SELECT count(*)::text AS count')) return Promise.resolve([{ count: '0' }]);
      return Promise.resolve([]);
    });

    const result = (await repo.workspace(item.actorId, item.periodId)) as {
      accounts: { id: string; code: string; name: string }[];
      selectedPeriodId: string;
      overview: { balance: { balanced: boolean }; automation: { enabled: boolean } };
    };

    expect(result.selectedPeriodId).toBe(item.periodId);
    expect(result.accounts).toEqual([{ id: 'account-411000', code: '411000', name: 'Clients' }]);
    expect(result.overview.balance.balanced).toBe(true);
    expect(result.overview.automation.enabled).toBe(true);
    expect(tx.ledgerAccount.findMany).not.toHaveBeenCalled();
  });

  it('ne conserve pas un échec si une autre transaction a déjà validé la pièce', async () => {
    jest.spyOn(repo, 'postSource').mockRejectedValue(new ConflictException('Conflit'));
    tx.ledgerEntry.findUnique.mockResolvedValue({ postedAt: new Date() });
    await expect(repo.runAutomaticCycle()).resolves.toEqual({ processed: 0, failed: 1 });
    expect(tx.ledgerAutomationFailure.upsert).not.toHaveBeenCalled();
  });

  it.each([
    { enabled: false, revision: 2, actorId: 'admin' },
    { enabled: true, revision: 3, actorId: 'admin' },
    { enabled: true, revision: 2, actorId: 'other' },
  ])('ignore une configuration devenue obsolète : %j', async (config) => {
    jest.spyOn(repo, 'postSource').mockRejectedValue(new ConflictException('Conflit'));
    tx.ledgerAutomation.findUnique.mockResolvedValue(config);
    await repo.runAutomaticCycle();
    expect(tx.ledgerAutomationFailure.upsert).not.toHaveBeenCalled();
  });

  it('ignore un échec après clôture de la période', async () => {
    jest.spyOn(repo, 'postSource').mockRejectedValue(new ConflictException('Conflit'));
    tx.ledgerPeriod.findUnique.mockResolvedValue({ closedAt: new Date() });
    await repo.runAutomaticCycle();
    expect(tx.ledgerAutomationFailure.upsert).not.toHaveBeenCalled();
  });

  it('ne journalise pas un échec avec un acteur devenu inactif', async () => {
    jest.spyOn(repo, 'postSource').mockRejectedValue(new ConflictException('Conflit'));
    tx.user.findFirst.mockResolvedValueOnce({ id: item.actorId }).mockResolvedValueOnce(null);
    await repo.runAutomaticCycle();
    expect(tx.ledgerAutomationFailure.upsert).not.toHaveBeenCalled();
  });

  it('laisse au cycle suivant une pièce croisée par une vente, sans la signaler en échec', async () => {
    jest.useFakeTimers({ advanceTimers: 50 });
    const crossed = new Prisma.PrismaClientKnownRequestError('conflit', {
      code: 'P2010',
      clientVersion: 'test',
      meta: { code: '40001' },
    });
    tx.ledgerEntry.findUnique.mockRejectedValue(crossed);
    await expect(repo.runAutomaticCycle()).resolves.toEqual({ processed: 0, failed: 0 });
    expect(tx.ledgerAutomationFailure.upsert).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('enregistre un échec réel dans une transaction sérialisable sans détail technique', async () => {
    jest.spyOn(repo, 'postSource').mockRejectedValue(new Error('secret technique'));
    await repo.runAutomaticCycle();
    expect(transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }),
    );
    // Recherche des mois de TVA à liquider, puis deux verrous de configuration.
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);
    expect(tx.ledgerAutomationFailure.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          periodId: item.periodId,
          sourceId: item.id,
          lastError: 'Échec technique de la comptabilisation automatique.',
        }),
      }),
    );
  });

  it('nettoie l’échec dans la transaction de répétition d’une écriture déjà validée', async () => {
    const entry = { id: 'entry', periodId: item.periodId, postedAt: new Date() };
    tx.ledgerEntry.findUnique.mockResolvedValue(entry);
    await expect(repo.runAutomaticCycle()).resolves.toEqual({ processed: 1, failed: 0 });
    expect(tx.ledgerAutomationFailure.deleteMany).toHaveBeenCalledWith({
      where: { periodId: item.periodId, sourceType: item.type, sourceId: item.id },
    });
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('crée automatiquement l’exercice courant et active son automatisation sans chevauchement', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:00:00.000Z'));
    tx.ledgerPeriod.findMany.mockResolvedValue([]);
    tx.ledgerAutomation.findUnique.mockResolvedValue(null);
    prisma.$queryRaw.mockReset().mockResolvedValue([]);
    tx.ledgerPeriod.create.mockResolvedValue({ id: 'new-period' });

    await expect(repo.runAutomaticCycle()).resolves.toEqual({ processed: 0, failed: 0 });

    expect(tx.ledgerPeriod.create).toHaveBeenCalledWith({
      data: {
        name: 'Exercice comptable 2026',
        startsAt: new Date('2026-01-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    expect(tx.ledgerAutomation.create).toHaveBeenCalledWith({
      data: { periodId: 'new-period', enabled: true, actorId: item.actorId },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'LEDGER_PERIOD_CREATED', entityId: 'new-period' }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'LEDGER_AUTOMATION_ENABLED', entityId: 'new-period' }),
    });
  });

  it('complète automatiquement les intervalles absents sans chevaucher une période existante', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:00:00.000Z'));
    const existing = {
      id: 'existing-period',
      startsAt: new Date('2026-03-01T00:00:00.000Z'),
      endsAt: new Date('2026-08-31T00:00:00.000Z'),
      closedAt: null,
    };
    tx.ledgerPeriod.findMany.mockResolvedValue([existing]);
    tx.ledgerAutomation.findUnique
      .mockResolvedValueOnce({ periodId: existing.id, enabled: false, actorId: item.actorId })
      .mockResolvedValue(null);
    prisma.$queryRaw.mockReset().mockResolvedValue([]);

    await expect(repo.runAutomaticCycle()).resolves.toEqual({ processed: 0, failed: 0 });

    expect(tx.ledgerAutomation.update).not.toHaveBeenCalled();
    expect(tx.ledgerPeriod.create).toHaveBeenNthCalledWith(1, {
      data: {
        name: 'Exercice comptable 2026 (1: 2026-01-01 - 2026-02-28)',
        startsAt: new Date('2026-01-01T00:00:00.000Z'),
        endsAt: new Date('2026-02-28T00:00:00.000Z'),
      },
    });
    expect(tx.ledgerPeriod.create).toHaveBeenNthCalledWith(2, {
      data: {
        name: 'Exercice comptable 2026 (2: 2026-09-01 - 2026-12-31)',
        startsAt: new Date('2026-09-01T00:00:00.000Z'),
        endsAt: new Date('2026-12-31T00:00:00.000Z'),
      },
    });
    expect(tx.ledgerAutomation.create).toHaveBeenCalledTimes(2);
  });
});
