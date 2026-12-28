import type { AccountingExportData } from '../application/accounting.port';
import { amount, companyContact, date } from './report-format';
import { createPdfReport } from './report-pdf';
import { amountCell, createWorkbook, headerRow, Row, stringRow } from './report-xlsx';

function sourceLabel(value: string | null): string {
  const labels: Record<string, string> = {
    INVOICE: 'Facture',
    CREDIT_NOTE: 'Avoir',
    CASH_TRANSFER: 'Transfert de caisse',
    PAYMENT: 'Règlement',
    PAYMENT_REVERSAL: 'Annulation de règlement',
    EXPENSE: 'Dépense',
    EXPENSE_REFUND: 'Remboursement de dépense',
    GOODS_RECEIPT: 'Réception fournisseur',
    SUPPLIER_RETURN: 'Retour fournisseur',
    CASH_MOVEMENT: 'Mouvement de caisse',
    CASH_VARIANCE: 'Écart de clôture de caisse',
    CASH_SESSION_OPENING: 'Variation du fond initial de caisse',
    SUPPLIER_INVOICE: 'Facture fournisseur',
    SUPPLIER_PAYMENT: 'Paiement fournisseur',
    SUPPLIER_PAYMENT_REVERSAL: 'Annulation de paiement fournisseur',
    SUPPLIER_CREDIT: 'Avoir fournisseur',
    VAT_SETTLEMENT: 'Liquidation de TVA',
    VAT_PAYMENT: 'Versement de TVA',
    STOCK_PERIODIC_VALUATION: 'Valorisation du stock en fin de période',
    STOCK_OPENING_VALUATION: 'Import initial du stock',
  };
  return value ? (labels[value] ?? value) : 'Correction / historique';
}

function officialStatements(data: AccountingExportData) {
  const { balanceSheet, incomeStatement, cashFlow } = data.statements.syscohada;
  return [
    ['BILAN - ACTIF', balanceSheet.assets],
    ['BILAN - PASSIF', balanceSheet.liabilities],
    ['COMPTE DE RÉSULTAT', incomeStatement],
    ['TABLEAU DES FLUX DE TRÉSORERIE', cashFlow],
  ] as const;
}

export class AccountingExportRenderer {
  pdf(data: AccountingExportData): Buffer {
    const report = createPdfReport(
      data.company,
      'DOSSIER COMPTABLE',
      `${data.period.name}  |  ${date(data.period.startsAt, data.company.timeZone)} - ${date(data.period.endsAt, data.company.timeZone)}`,
    );
    const { section, table } = report;
    report.note(
      `Émis le ${date(new Date(), data.company.timeZone)} · ${data.period.closedAt ? 'Période clôturée' : 'Période ouverte'}`,
      9,
      22,
    );
    report.note(
      `${data.company.legalForm} · RCCM ${data.company.registrationNumber} · NINEA ${data.company.taxId}`,
    );
    report.note(companyContact(data.company), 8, 20);
    section('SYNTHÈSE FINANCIÈRE');
    const summaryRows = data.statements.complete
      ? [
          ['Produits', amount(data.statements.incomeStatement.revenue)],
          ['Charges', amount(data.statements.incomeStatement.expenses)],
          ['Résultat de la période', amount(data.statements.incomeStatement.result)],
          ['Total actif', amount(data.statements.balanceSheet.assets)],
          ['Total dettes', amount(data.statements.balanceSheet.liabilities)],
          ['Capitaux propres', amount(data.statements.balanceSheet.totalEquity)],
          ['Total passif', amount(data.statements.balanceSheet.totalLiabilitiesAndEquity)],
          ['Écart bilan', amount(data.statements.balanceSheet.difference)],
        ]
      : [['États financiers', 'Incomplets : des comptes doivent être classifiés']];
    table(
      [
        { title: 'INDICATEUR', width: 300 },
        { title: 'MONTANT / ÉTAT', width: 227 },
      ],
      summaryRows,
    );
    for (const [title, statement] of officialStatements(data)) {
      section(title);
      table(
        [
          { title: 'RÉF.', width: 40 },
          { title: 'POSTE', width: 287 },
          { title: 'EXERCICE N', width: 100, align: 'right' },
          { title: 'EXERCICE N-1', width: 100, align: 'right' },
        ],
        statement.map((line) => [
          line.ref,
          line.label,
          amount(line.amount),
          line.previous === null ? '-' : amount(line.previous),
        ]),
      );
    }
    section('CONTRÔLES DE LA PÉRIODE');
    table(
      [
        { title: 'CONTRÔLE', width: 300 },
        { title: 'RÉSULTAT', width: 227 },
      ],
      [
        ['Balance débit / crédit', data.balance.balanced ? 'Équilibrée' : 'À vérifier'],
        ['Pièces métier en attente', data.statements.pendingSources],
        ['Écritures non validées', String(data.statements.unpostedEntries)],
        ['Périodes antérieures ouvertes', String(data.statements.priorOpenPeriods)],
        ['Éléments de stock sans valeur de clôture', data.statements.coverage.unvaluedStockItems],
        ['Écarts de clôture de caisse', data.statements.coverage.cashVarianceSessions],
        [
          'Solde non rapproché du compte 471000',
          amount(data.statements.coverage.unreconciledSuspenseBalance),
        ],
        ['Niveau de fiabilité', data.statements.provisional ? 'Provisoire' : 'Clôturé et contrôlé'],
      ],
    );
    if (!data.statements.complete) {
      section('COMPTES À CLASSIFIER');
      table(
        [
          { title: 'COMPTE', width: 95 },
          { title: 'INTITULÉ', width: 432 },
        ],
        data.statements.unclassified.map((row) => [row.code, row.name]),
      );
    }

    section('BALANCE GÉNÉRALE');
    table(
      [
        { title: 'COMPTE', width: 60 },
        { title: 'INTITULÉ', width: 207 },
        { title: 'DÉBIT', width: 85, align: 'right' },
        { title: 'CRÉDIT', width: 85, align: 'right' },
        { title: 'SOLDE', width: 90, align: 'right' },
      ],
      [
        ...data.balance.rows.map((row) => [
          row.code,
          row.name,
          amount(row.debit),
          amount(row.credit),
          amount(row.balance),
        ]),
        ['TOTAL', '', amount(data.balance.debit), amount(data.balance.credit), ''],
      ],
    );

    section('GRAND LIVRE · ÉCRITURES VALIDÉES');
    const ledgerRows = data.entries.flatMap((entry) =>
      entry.lines.map((line) => [
        date(entry.date, data.company.timeZone),
        entry.journalCode,
        line.accountCode,
        `${entry.description} · ${line.accountName}`,
        amount(line.debit),
        amount(line.credit),
      ]),
    );
    table(
      [
        { title: 'DATE', width: 58 },
        { title: 'JOURNAL', width: 58 },
        { title: 'COMPTE', width: 64 },
        { title: 'LIBELLÉ / COMPTE', width: 180 },
        { title: 'DÉBIT', width: 83, align: 'right' },
        { title: 'CRÉDIT', width: 84, align: 'right' },
      ],
      ledgerRows.length ? ledgerRows : [['', '', '', 'Aucune écriture validée', '', '']],
    );
    return report.finish('Document établi à partir des écritures validées.');
  }

  xlsx(data: AccountingExportData): Buffer {
    const summary: Row[] = [
      stringRow('', '', data.company.name, '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 1 : 0,
      })),
      stringRow('', '', 'DOSSIER COMPTABLE', '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 2 : 0,
      })),
      stringRow(
        '',
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
      ).map((cell, index) => ({ ...cell, style: index >= 2 ? 2 : 0 })),
      stringRow(
        '',
        '',
        `${data.company.legalForm} · RCCM ${data.company.registrationNumber} · NINEA ${data.company.taxId}`,
        '',
        '',
        '',
      ).map((cell, index) => ({ ...cell, style: index >= 2 ? 2 : 0 })),
      stringRow('', '', companyContact(data.company), '', '', '').map((cell, index) => ({
        ...cell,
        style: index >= 2 ? 2 : 0,
      })),
      stringRow('', '', `Généré le ${date(new Date(), data.company.timeZone)}`, '', '', ''),
      [],
      [
        { value: 'SYNTHÈSE FINANCIÈRE', style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
      ],
      headerRow('SECTION', 'INDICATEUR', 'VALEUR (FCFA)'),
    ];
    const summaryItems = data.statements.complete
      ? [
          ['Compte de résultat', 'Produits', amount(data.statements.incomeStatement.revenue)],
          ['Compte de résultat', 'Charges', amount(data.statements.incomeStatement.expenses)],
          ['Compte de résultat', 'Résultat', amount(data.statements.incomeStatement.result)],
          ['Bilan', 'Actif', amount(data.statements.balanceSheet.assets)],
          ['Bilan', 'Dettes', amount(data.statements.balanceSheet.liabilities)],
          ['Bilan', 'Capitaux propres', amount(data.statements.balanceSheet.totalEquity)],
          ['Bilan', 'Total passif', amount(data.statements.balanceSheet.totalLiabilitiesAndEquity)],
          ['Bilan', 'Écart', amount(data.statements.balanceSheet.difference)],
        ]
      : [['États financiers', 'État', 'Incomplets : comptes à classifier']];
    summaryItems.forEach((item, index) => {
      const row: Row = [
        { value: item[0], style: index % 2 ? 0 : 4 },
        { value: item[1], style: index % 2 ? 0 : 4 },
      ];
      const raw = data.statements.complete
        ? item[2]
            .replace(/ FCFA$/, '')
            .replace(/ /g, '')
            .replace(',', '.')
        : '';
      row.push(data.statements.complete ? amountCell(raw) : { value: item[2] });
      summary.push(row);
    });
    summary.push([], headerRow('CONTRÔLES', 'ÉTAT', 'VALEUR'));
    summary.push(
      stringRow('Balance', 'Débit / crédit', data.balance.balanced ? 'Équilibrée' : 'À vérifier'),
      stringRow('Automatisation', 'Pièces en attente', data.statements.pendingSources),
      stringRow('Intégrité', 'Écritures non validées', String(data.statements.unpostedEntries)),
      stringRow('Intégrité', 'Périodes antérieures ouvertes', String(data.statements.priorOpenPeriods)),
      stringRow(
        'Valorisation',
        'Éléments de stock sans valeur de clôture',
        data.statements.coverage.unvaluedStockItems,
      ),
      stringRow('Trésorerie', 'Écarts de clôture de caisse', data.statements.coverage.cashVarianceSessions),
      stringRow(
        'Intégrité',
        'Solde non rapproché du compte 471000',
        amount(data.statements.coverage.unreconciledSuspenseBalance),
      ),
      stringRow('Statut', 'États', data.statements.provisional ? 'Provisoires' : 'Clôturés et contrôlés'),
    );

    const balanceRows: Row[] = [
      [
        { value: `${data.company.name} · BALANCE GÉNÉRALE`, style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ],
      stringRow('', data.period.name, '', '', ''),
      stringRow(
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
      ),
      [],
      headerRow('Compte', 'Intitulé', 'Débit (FCFA)', 'Crédit (FCFA)', 'Solde net (FCFA)'),
      ...data.balance.rows.map((row) => [
        { value: row.code },
        { value: row.name },
        amountCell(row.debit),
        amountCell(row.credit),
        amountCell(row.balance),
      ]),
      [
        { value: 'TOTAL', style: 6 },
        { value: '', style: 6 },
        { ...amountCell(data.balance.debit), style: 6 },
        { ...amountCell(data.balance.credit), style: 6 },
        { value: '', style: 6 },
      ],
    ];

    const journalRows: Row[] = [
      [
        { value: `${data.company.name} · GRAND LIVRE`, style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ],
      stringRow('', data.period.name, '', '', '', '', '', ''),
      stringRow(
        '',
        `${date(data.period.startsAt, data.company.timeZone)} au ${date(data.period.endsAt, data.company.timeZone)}`,
        '',
        '',
        '',
        '',
        '',
        '',
      ),
      [],
      headerRow(
        'Date',
        'Journal',
        'Origine',
        'Libellé',
        'Compte',
        'Intitulé du compte',
        'Débit (FCFA)',
        'Crédit (FCFA)',
      ),
      ...data.entries.flatMap((entry) =>
        entry.lines.map((line) => [
          { value: date(entry.date, data.company.timeZone) },
          { value: `${entry.journalCode} · ${entry.journalName}` },
          { value: sourceLabel(entry.sourceType) },
          { value: entry.description },
          { value: line.accountCode },
          { value: line.accountName },
          amountCell(line.debit),
          amountCell(line.credit),
        ]),
      ),
    ];

    const statementRows: Row[] = [
      [
        { value: `${data.company.name} · ÉTATS FINANCIERS SYSCOHADA`, style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ],
      stringRow('', data.period.name, '', ''),
      ...officialStatements(data).flatMap(([title, statement]) => [
        [],
        [
          { value: title, style: 2 },
          { value: '', style: 2 },
          { value: '', style: 2 },
          { value: '', style: 2 },
        ],
        headerRow('Réf.', 'Poste', 'Exercice N (FCFA)', 'Exercice N-1 (FCFA)'),
        ...statement.map((line) => [
          { value: line.ref, style: line.total ? 4 : 0 },
          { value: line.label, style: line.total ? 4 : 0 },
          amountCell(line.amount),
          line.previous === null ? { value: '' } : amountCell(line.previous),
        ]),
      ]),
    ];

    return createWorkbook(data.company, [
      {
        name: 'Synthèse',
        rows: summary,
        widths: [25, 40, 28, 28, 28, 28],
        merges: ['A1:B1', 'C1:F1', 'C2:F2', 'C3:F3', 'C4:F4', 'C5:F5', 'C6:F6'],
      },
      {
        name: 'Balance',
        rows: balanceRows,
        widths: [18, 46, 20, 20, 22],
        freeze: 5,
        filter: `A5:E${Math.max(5, data.balance.rows.length + 5)}`,
        merges: ['A1:E1', 'B2:E2', 'B3:E3'],
      },
      {
        name: 'Grand livre',
        rows: journalRows,
        widths: [16, 24, 24, 42, 18, 34, 20, 20],
        freeze: 5,
        filter: `A5:H${Math.max(5, journalRows.length)}`,
        merges: ['A1:H1', 'B2:H2', 'B3:H3'],
      },
      { name: 'États SYSCOHADA', rows: statementRows, widths: [8, 58, 22, 22], merges: ['A1:D1', 'B2:D2'] },
    ]);
  }
}
