import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../../../..');
const LABELS = join(root, '../frontend/src/app/features/audit/presentation/audit-labels.ts');

/** Fin d’un code d’action : tout ce que le serveur écrit au journal suit cette convention. */
const ACTION =
  /['`]((?:[A-Z]+_)+(?:ACCEPTED|ACTIVATED|ADJUSTMENT|ALLOCATED|APPROVED|ARCHIVED|ASSIGNED|CANCELLED|CHANGED|CLASSIFIED|CLOSED|COMPLETED|CONFIRMED|CREATED|DEACTIVATED|DISABLED|DOWNLOADED|ENABLED|EXPIRED|FAILED|IMPORTED|ISSUED|OPENED|PAID|POSTED|PREVIEWED|RECEIVED|RECONCILED|RECORDED|REFUNDED|REASSIGNED|REGISTERED|REMOVED|REPAIRED|REPLENISHED|REVERSED|SHIPPED|STARTED|UPDATED|VALIDATED|VALUED|DEBIT|CREDIT))['`]/g;

/** Codes composés à l’exécution, que la lecture du texte ne peut pas voir. */
const BUILT = [
  ...['CREATED', 'APPROVED', 'SHIPPED', 'RECEIPT', 'CLOSED_WITH_DISCREPANCY', 'RECEIVED', 'CANCELLED'].map(
    (step) => `TRANSFER_${step}`,
  ),
  ...['ACCEPTED', 'CANCELLED', 'EXPIRED'].map((status) => `PROFORMA_${status}`),
  ...['COMPANY_LOGO', 'COMPANY_STAMP', 'COMPANY_SIGNATURE', 'PRODUCT_PHOTO', 'PRODUCT_SHEET'].map(
    (kind) => `${kind}_UPLOADED`,
  ),
  'LOW_STOCK',
  'OUT_OF_STOCK',
  'PAYMENT_OVERDUE',
  'CUSTOMER_REMINDER_DUE',
];

/** Types de mouvement et statuts qui suivent la même convention sans être des actions. */
const NOT_ACTIONS = ['INVENTORY_ADJUSTMENT', 'MANUAL_ADJUSTMENT', 'PARTIALLY_PAID'];

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /(?<!\.spec)\.(ts|cjs)$/.test(name) ? [path] : [];
  });
}

function writtenActions(): string[] {
  const found = new Set(BUILT);
  for (const path of [...sources(join(root, 'src')), ...sources(join(root, 'scripts'))]) {
    const content = readFileSync(path, 'utf8');
    if (!/auditLog|\.audit\(|auditAccounting|recordAccess|auditEvents/.test(content)) continue;
    for (const match of content.matchAll(ACTION)) found.add(match[1]!);
  }
  return [...found].filter((action) => !NOT_ACTIONS.includes(action)).sort();
}

describe('Libellés du journal d’audit', () => {
  const labels = readFileSync(LABELS, 'utf8');
  const actions = writtenActions();

  it('retrouve les actions écrites par le serveur', () => {
    expect(actions.length).toBeGreaterThan(90);
  });

  it('donne un libellé et une phrase précise à chaque action', () => {
    const missing = actions.filter((action) => !new RegExp(`\\n  ${action}: \\[`).test(labels));
    expect(missing).toEqual([]);
  });
});
