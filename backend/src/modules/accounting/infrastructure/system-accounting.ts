import { Prisma, type LedgerAccountClass, type PaymentMethod } from '@prisma/client';

const PAYMENT_METHODS: PaymentMethod[] = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY', 'OTHER'];

const SYSTEM_ACCOUNTS: { code: string; name: string }[] = [
  { code: '101000', name: 'Capital social' },
  { code: '311000', name: 'Stocks de marchandises' },
  { code: '401000', name: 'Fournisseurs' },
  { code: '411000', name: 'Clients' },
  { code: '445600', name: 'TVA déductible' },
  { code: '445700', name: 'TVA collectée' },
  { code: '471000', name: 'Compte d’attente' },
  { code: '511000', name: 'Valeurs à encaisser' },
  { code: '521000', name: 'Banque' },
  { code: '552000', name: 'Monnaie électronique' },
  { code: '571000', name: 'Caisse' },
  { code: '601000', name: 'Achats de marchandises' },
  { code: '603100', name: 'Variation des stocks de marchandises' },
  { code: '605500', name: 'Fournitures non stockables' },
  { code: '605900', name: 'Eau, électricité et énergie' },
  { code: '618100', name: 'Transports et déplacements' },
  { code: '624300', name: 'Entretien et maintenance' },
  { code: '658800', name: 'Autres charges diverses' },
  { code: '701000', name: 'Ventes de marchandises' },
  { code: '758800', name: 'Écarts de caisse excédentaires' },
];

const SYSTEM_JOURNALS = [
  { code: 'AC', name: 'Achats' },
  { code: 'BQ', name: 'Banque et moyens de paiement' },
  { code: 'CA', name: 'Caisse' },
  { code: 'OD', name: 'Opérations diverses' },
  { code: 'VE', name: 'Ventes' },
] as const;

type SystemRule = {
  key: string;
  journal: (typeof SYSTEM_JOURNALS)[number]['code'];
  debit: string;
  credit: string;
  tax?: string;
};

const norm = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('fr');

export function expenseAccountCode(categoryName: string): string {
  const name = norm(categoryName);
  if (/transport|livraison|deplacement|voyage/.test(name)) return '618100';
  if (/fourniture|bureau|papeterie/.test(name)) return '605500';
  if (/electricite|eau|energie|internet|telecom/.test(name)) return '605900';
  if (/maintenance|entretien|reparation/.test(name)) return '624300';
  return '658800';
}

export function paymentAccountCode(method: PaymentMethod, direction: 'receipt' | 'expense'): string {
  switch (method) {
    case 'CASH':
      return '571000';
    case 'BANK_TRANSFER':
      return '521000';
    case 'CHEQUE':
      return direction === 'receipt' ? '511000' : '521000';
    case 'MOBILE_MONEY':
      return '552000';
    case 'OTHER':
      return '471000';
  }
}

function inferredClass(code: string, name: string): LedgerAccountClass | null {
  if (/^4456/.test(code)) return 'ASSET';
  if (/^4457/.test(code)) return 'LIABILITY';
  if (/^10|^11|^12|^13|^14/.test(code)) return 'EQUITY';
  if (/^1/.test(code)) return 'LIABILITY';
  if (/^[23]/.test(code)) return 'ASSET';
  if (/^40|^42|^43|^44|^45/.test(code)) return 'LIABILITY';
  if (/^41/.test(code)) return 'ASSET';
  if (/^46|^47|^48/.test(code)) {
    const label = norm(name);
    if (/client|creance|debiteur|avance|charge.*avance|tva deductible/.test(label)) return 'ASSET';
    if (/fournisseur|dette|crediteur|produit.*avance|tva collectee/.test(label)) return 'LIABILITY';
    return null;
  }
  if (/^49/.test(code)) return 'ASSET';
  if (/^56/.test(code)) return 'LIABILITY';
  if (/^5/.test(code)) return 'ASSET';
  if (/^6/.test(code)) return 'EXPENSE';
  if (/^7/.test(code)) return 'REVENUE';
  return null;
}

export async function ensureSystemAccounting(tx: Prisma.TransactionClient, actorId: string): Promise<void> {
  let allAccounts = await tx.ledgerAccount.findMany({
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  const existingCodes = new Set(allAccounts.map((account) => account.code));
  const missingAccounts = SYSTEM_ACCOUNTS.filter((account) => !existingCodes.has(account.code));
  if (missingAccounts.length) {
    await tx.ledgerAccount.createMany({
      data: missingAccounts.map(({ code, name }) => ({ code, name })),
      skipDuplicates: true,
    });
    allAccounts = await tx.ledgerAccount.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    const accountAudits = [];
    for (const definition of missingAccounts) {
      const account = allAccounts.find((item) => item.code === definition.code);
      if (account)
        accountAudits.push({
          actorId,
          action: 'LEDGER_SYSTEM_ACCOUNT_CREATED',
          entityType: 'Accounting' as const,
          entityId: account.id,
          payload: { code: definition.code, name: definition.name },
        });
    }
    if (accountAudits.length) await tx.auditLog.createMany({ data: accountAudits });
  }
  const accounts = new Map(allAccounts.map((account) => [account.code, account.id]));

  let allJournals = await tx.ledgerJournal.findMany({
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  const existingJournalCodes = new Set(allJournals.map((journal) => journal.code));
  const missingJournals = SYSTEM_JOURNALS.filter((journal) => !existingJournalCodes.has(journal.code));
  if (missingJournals.length) {
    await tx.ledgerJournal.createMany({ data: missingJournals, skipDuplicates: true });
    allJournals = await tx.ledgerJournal.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
    const journalAudits = [];
    for (const definition of missingJournals) {
      const journal = allJournals.find((item) => item.code === definition.code);
      if (journal)
        journalAudits.push({
          actorId,
          action: 'LEDGER_SYSTEM_JOURNAL_CREATED',
          entityType: 'Accounting' as const,
          entityId: journal.id,
          payload: definition,
        });
    }
    if (journalAudits.length) await tx.auditLog.createMany({ data: journalAudits });
  }
  const journals = new Map(allJournals.map((journal) => [journal.code, journal.id]));

  const rules: SystemRule[] = [
    { key: 'INVOICE', journal: 'VE', debit: '411000', credit: '701000', tax: '445700' },
    { key: 'GOODS_RECEIPT', journal: 'AC', debit: '601000', credit: '401000' },
    { key: 'CASH_IN', journal: 'CA', debit: '571000', credit: '471000' },
    { key: 'CASH_OUT', journal: 'CA', debit: '471000', credit: '571000' },
  ];

  for (const method of PAYMENT_METHODS) {
    const tender = paymentAccountCode(method, 'receipt');
    const paymentJournal = method === 'CASH' ? 'CA' : method === 'OTHER' ? 'OD' : 'BQ';
    rules.push({
      key: `PAYMENT:${method}`,
      journal: paymentJournal,
      debit: tender,
      credit: '411000',
    });
  }

  const categories = await tx.expenseCategory.findMany({ orderBy: { name: 'asc' } });
  for (const category of categories) {
    const expenseAccount = expenseAccountCode(category.name);
    for (const method of PAYMENT_METHODS) {
      rules.push({
        key: `EXPENSE:${method}:${category.id}`,
        journal: method === 'CASH' ? 'CA' : method === 'OTHER' ? 'OD' : 'BQ',
        debit: expenseAccount,
        credit: paymentAccountCode(method, 'expense'),
      });
    }
  }

  const managedKeys = rules.map((rule) => rule.key);
  const storedRules = await tx.ledgerPostingRule.findMany({
    select: { key: true, journalId: true, debitAccountId: true, creditAccountId: true, taxAccountId: true },
  });
  const rulesByKey = new Map(storedRules.map((rule) => [rule.key, rule]));
  const managedKeySet = new Set(managedKeys);
  const missingRules: Prisma.LedgerPostingRuleCreateManyInput[] = [];
  const ruleAudits: Prisma.AuditLogCreateManyInput[] = [];
  const obsoleteRules = storedRules.filter((stored) => !managedKeySet.has(stored.key));

  for (const rule of rules) {
    const data = {
      journalId: journals.get(rule.journal)!,
      debitAccountId: accounts.get(rule.debit)!,
      creditAccountId: accounts.get(rule.credit)!,
      taxAccountId: rule.tax ? accounts.get(rule.tax)! : null,
    };
    const existing = rulesByKey.get(rule.key);
    if (
      existing &&
      existing.journalId === data.journalId &&
      existing.debitAccountId === data.debitAccountId &&
      existing.creditAccountId === data.creditAccountId &&
      existing.taxAccountId === data.taxAccountId
    )
      continue;

    if (existing) {
      await tx.ledgerPostingRule.update({ where: { key: rule.key }, data });
    } else {
      missingRules.push({ key: rule.key, ...data });
    }
    ruleAudits.push({
      actorId,
      action: existing ? 'LEDGER_SYSTEM_RULE_REPAIRED' : 'LEDGER_SYSTEM_RULE_CREATED',
      entityType: 'Accounting',
      entityId: rule.key,
      payload: data,
    });
  }

  if (missingRules.length) {
    await tx.ledgerPostingRule.createMany({ data: missingRules, skipDuplicates: true });
  }
  if (ruleAudits.length) await tx.auditLog.createMany({ data: ruleAudits });
  if (obsoleteRules.length) {
    await tx.ledgerPostingRule.deleteMany({
      where: { key: { in: obsoleteRules.map((rule) => rule.key) } },
    });
    await tx.auditLog.createMany({
      data: obsoleteRules.map((rule) => ({
        actorId,
        action: 'LEDGER_SYSTEM_RULE_REMOVED',
        entityType: 'Accounting',
        entityId: rule.key,
      })),
    });
  }

  // Classify the chart in one lookup; only genuinely mismatched legacy rows need more queries.
  const classifications = await tx.ledgerAccountClassification.findMany({
    select: { accountId: true, category: true },
  });
  const classificationsByAccount = new Map(classifications.map((item) => [item.accountId, item.category]));
  const unclassified: { accountId: string; category: LedgerAccountClass }[] = [];
  const mismatched: { accountId: string; code: string; category: LedgerAccountClass }[] = [];
  for (const account of allAccounts) {
    const category = inferredClass(account.code, account.name);
    if (!category) continue;
    const existing = classificationsByAccount.get(account.id);
    if (!existing) {
      unclassified.push({ accountId: account.id, category });
      continue;
    }
    if (existing === category) continue;
    mismatched.push({ accountId: account.id, code: account.code, category });
  }

  const usedClassificationRows = mismatched.length
    ? await tx.ledgerLine.findMany({
        where: {
          accountId: { in: mismatched.map((item) => item.accountId) },
          entry: { postedAt: { not: null } },
        },
        select: { accountId: true },
        distinct: ['accountId'],
      })
    : [];
  const usedAccountIds = new Set(usedClassificationRows.map((row) => row.accountId));
  const reclassifications = mismatched.filter((item) => !usedAccountIds.has(item.accountId));
  for (const item of reclassifications) {
    await tx.ledgerAccountClassification.update({
      where: { accountId: item.accountId },
      data: { category: item.category, classifiedBy: actorId },
    });
  }
  if (reclassifications.length)
    await tx.auditLog.createMany({
      data: reclassifications.map((item) => ({
        actorId,
        action: 'LEDGER_SYSTEM_ACCOUNT_RECLASSIFIED',
        entityType: 'Accounting',
        entityId: item.accountId,
        payload: { code: item.code, category: item.category },
      })),
    });

  if (unclassified.length) {
    await tx.ledgerAccountClassification.createMany({
      data: unclassified.map(({ accountId, category }) => ({ accountId, category, classifiedBy: actorId })),
      skipDuplicates: true,
    });
    await tx.auditLog.createMany({
      data: unclassified.map((item) => ({
        actorId,
        action: 'LEDGER_SYSTEM_ACCOUNT_CLASSIFIED',
        entityType: 'Accounting',
        entityId: item.accountId,
        payload: { category: item.category },
      })),
    });
  }
}
