import type { MonthlyVatStatement } from '../application/monthly-vat.service';
import { amount, date, type ReportCompany } from './report-format';
import { createPdfReport, type PdfColumn } from './report-pdf';
import { amountCell, createWorkbook, headerRow, stringRow, type Row } from './report-xlsx';

interface VatTable {
  title: string;
  columns: PdfColumn[];
  rows: { cells: string[]; amounts: string[] }[];
  totals: string[];
}

const column = (title: string, width: number): PdfColumn => ({ title, width });
const money = (title: string): PdfColumn => ({ title, width: 80, align: 'right' });

function sum(values: (string | null)[]): string {
  const total = values.reduce((cents, value) => cents + Math.round(Number(value ?? 0) * 100), 0);
  return (total / 100).toFixed(2);
}

function summary(data: MonthlyVatStatement): [string, string][] {
  return [
    ['TVA collectée sur les ventes', data.totals.collected],
    ['TVA des avoirs clients (à retrancher)', data.totals.credited],
    ['TVA déductible sur factures fournisseurs', data.totals.deductibleInvoices],
    ['TVA déductible sur dépenses', data.totals.deductibleExpenses],
    ['TVA des avoirs fournisseurs (à reverser)', data.totals.supplierCredits],
    ['Solde du mois', data.totals.net],
    ['Crédit de TVA reporté des mois précédents', data.totals.previousCredit],
    ['TVA à payer', data.totals.payable],
    ['Crédit de TVA à reporter', data.totals.credit],
  ];
}

/** Détail des pièces du mois, avec une ligne de total par tableau. */
function tables(data: MonthlyVatStatement): VatTable[] {
  const day = (value: Date | null) => (value ? date(value, 'UTC') : '');
  const table = (title: string, columns: PdfColumn[], rows: VatTable['rows']): VatTable => ({
    title,
    columns,
    rows,
    totals: rows[0] ? rows[0].amounts.map((_, i) => sum(rows.map((row) => row.amounts[i]))) : [],
  });
  return [
    table(
      'FACTURES CLIENTS',
      [
        column('FACTURE', 95),
        column('DATE', 62),
        column('CLIENT', 130),
        money('HT'),
        money('TVA'),
        money('TTC'),
      ],
      data.sales.map((row) => ({
        cells: [row.reference, day(row.issuedAt), row.customer],
        amounts: [row.ht, row.vat, row.ttc],
      })),
    ),
    table(
      'AVOIRS CLIENTS',
      [column('AVOIR', 150), column('DATE', 62), column('FACTURE', 235), money('TVA')],
      data.creditNotes.map((row) => ({
        cells: [row.reference, day(row.issuedAt), row.invoice],
        amounts: [row.vat ?? '0.00'],
      })),
    ),
    table(
      'FACTURES FOURNISSEURS',
      [
        column('FACTURE', 95),
        column('DATE', 62),
        column('FOURNISSEUR', 130),
        money('HT'),
        money('TVA'),
        money('TTC'),
      ],
      data.purchases.map((row) => ({
        cells: [
          row.reference,
          day(row.issuedAt),
          row.deductible ? row.supplier : `${row.supplier} (TVA exclue)`,
        ],
        amounts: [row.ht ?? '0.00', row.vat ?? '0.00', row.ttc ?? '0.00'],
      })),
    ),
    table(
      'DÉPENSES AVEC TVA DÉDUCTIBLE',
      [column('DÉPENSE', 225), column('DATE', 62), money('TVA'), money('TTC')],
      data.expenses.map((row) => ({
        cells: [row.description, day(row.issuedAt)],
        amounts: [row.vat, row.ttc],
      })),
    ),
    table(
      'AVOIRS FOURNISSEURS',
      [column('AVOIR', 225), column('DATE', 62), money('HT'), money('TVA')],
      data.supplierCredits.map((row) => ({
        cells: [row.reference, day(row.issuedAt)],
        amounts: [row.ht, row.vat],
      })),
    ),
  ];
}

const period = (data: MonthlyVatStatement) => data.month.split('-').reverse().join('/');

export function vatPdf(company: ReportCompany, data: MonthlyVatStatement): Buffer {
  const report = createPdfReport(company, 'DÉCLARATION DE TVA', `Période ${period(data)}`);
  report.note(`${company.legalForm} · RCCM ${company.registrationNumber} · NINEA ${company.taxId}`, 8, 20);
  report.section('SYNTHÈSE DU MOIS');
  report.table(
    [column('LIGNE', 387), money('MONTANT')],
    summary(data).map(([label, value]) => [label, amount(value)]),
  );
  for (const table of tables(data)) {
    report.section(table.title);
    const blank = table.columns.length - table.totals.length - 1;
    report.table(
      table.columns,
      table.rows.length
        ? [
            ...table.rows.map((row) => [...row.cells, ...row.amounts.map((value) => amount(value))]),
            ['TOTAL', ...Array<string>(blank).fill(''), ...table.totals.map((value) => amount(value))],
          ]
        : [['Aucune pièce sur la période']],
    );
  }
  for (const warning of data.warnings) report.note(warning);
  return report.finish('Montants à vérifier avant la déclaration officielle.');
}

export function vatXlsx(company: ReportCompany, data: MonthlyVatStatement): Buffer {
  const title = (value: string): Row => [{ value, style: 2 }];
  const summarySheet: Row[] = [
    // La colonne A de ces quatre lignes est réservée au logo.
    [
      { value: '', style: 1 },
      { value: `DÉCLARATION DE TVA · ${period(data)}`, style: 1 },
    ],
    stringRow('', company.name),
    stringRow('', `NINEA ${company.taxId}`),
    stringRow('', company.legalName === company.name ? '' : company.legalName),
    [],
    headerRow('Ligne', 'Montant (FCFA)'),
    ...summary(data).map(([label, value]) => [{ value: label }, amountCell(value)]),
    [],
    ...data.warnings.map((warning) => stringRow(warning)),
  ];
  const detail: Row[] = tables(data).flatMap((table) => {
    const blank = table.columns.length - table.totals.length - 1;
    return [
      title(table.title),
      headerRow(...table.columns.map((item) => item.title)),
      ...table.rows.map((row) => [...row.cells.map((value) => ({ value })), ...row.amounts.map(amountCell)]),
      table.rows.length
        ? [
            { value: 'TOTAL', style: 6 },
            ...Array.from({ length: blank }, () => ({ value: '', style: 6 })),
            ...table.totals.map((value) => ({ ...amountCell(value), style: 6 })),
          ]
        : stringRow('Aucune pièce sur la période'),
      [],
    ];
  });
  return createWorkbook(company, [
    { name: 'Synthèse TVA', rows: summarySheet, widths: [48, 52] },
    { name: 'Détail', rows: detail, widths: [34, 18, 34, 18, 18, 18] },
  ]);
}
