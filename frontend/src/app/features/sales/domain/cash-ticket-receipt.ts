import { formatMoney } from '../../dashboard/domain/dashboard.contract';
import { paymentMethods } from './payment.contract';

export interface TicketSnapshot {
  type: 'ORDER' | 'INVOICE' | 'PAYMENT';
  reference: string;
  customer: string;
  amount: string;
  orderTotal: string | null;
  method: string | null;
  issuedAt: string;
  cashier: string;
  /** Absents des tickets enregistrés avant leur ajout. */
  totalTax?: string;
  discount?: string | null;
  remaining?: string | null;
  credited?: string | null;
  company: {
    tradeName: string;
    legalName: string;
    address: string;
    phone: string;
    taxId: string;
    registrationNumber?: string;
  } | null;
  lines: { name: string; quantity: string; total: string }[];
}

export interface PrintableTicket {
  number: string;
  cancelled: boolean;
  snapshot: TicketSnapshot;
}

export const ticketTypeLabel = (type: TicketSnapshot['type']) =>
  ({ ORDER: 'Commande', INVOICE: 'Facture', PAYMENT: 'Règlement' })[type];

const AMOUNT_LABEL = {
  ORDER: 'Total de la commande',
  INVOICE: 'Total de la facture',
  PAYMENT: 'Montant encaissé',
} as const;

const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
const ticketDate = (value: string) =>
  new Intl.DateTimeFormat('fr-SN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Dakar',
  }).format(new Date(value));
const quantity = (value: string) => new Intl.NumberFormat('fr-FR').format(Number(value));
const methodLabel = (methods: string) =>
  methods
    .split(' + ')
    .map((method) =>
      method in paymentMethods ? paymentMethods[method as keyof typeof paymentMethods] : 'Autre',
    )
    .join(' + ');

/** Montant sans la devise : elle est annoncée une fois en tête des articles. */
const figure = (value: number) =>
  formatMoney(value.toFixed(2))
    .replace(/\s*FCFA$/, '')
    .replace(/,00$/, '');

const pair = (name: string, value: string, strong = false) =>
  `<tr${strong ? ' class="strong"' : ''}><td>${escapeHtml(name)}</td><td>${escapeHtml(value)}</td></tr>`;

const STYLE = `
  @page { margin: 0; } * { box-sizing: border-box; }
  /* Aligné à gauche et plus étroit que les 72 mm imprimables : un bloc centré est coupé à droite. */
  body { max-width: 66mm; margin: 0; padding: 3mm 1mm 10mm; color: #000; font: 12px/1.35 Arial, sans-serif; overflow-wrap: break-word; }
  h1 { font-size: 17px; margin: 0 0 1mm; } h2 { font-size: 13px; letter-spacing: 1px; margin: 0; }
  header, footer { text-align: center; } p { margin: 0; }
  .rule { border-top: 1px dashed #000; margin: 2.5mm 0; }
  .banner { border: 2px solid #000; text-align: center; font-weight: 700; padding: 1.5mm; margin-top: 2.5mm; }
  table { width: 100%; border-collapse: collapse; } td { padding: 0.6mm 0; vertical-align: top; }
  td + td { text-align: right; padding-left: 2mm; white-space: nowrap; }
  .info td:first-child { white-space: nowrap; }
  .info td + td { white-space: normal; overflow-wrap: anywhere; }
  .items td { padding: 1.2mm 0; } .items small { display: block; font-size: 11px; }
  .items th { font-size: 10px; text-align: left; border-bottom: 1px solid #000; padding-bottom: 1mm; }
  .items th + th { text-align: right; }
  .strong td { font-size: 15px; font-weight: 700; padding-top: 1.5mm; }
`;

/** Page 80 mm du ticket. Aucun script : l'impression est lancée par l'application. */
export function cashTicketHtml({ number, cancelled, snapshot: data }: PrintableTicket): string {
  const company = data.company;
  const rows = data.lines
    .map((line) => {
      const count = Number(line.quantity);
      const unit = count ? Number(line.total) / count : 0;
      return `<tr><td>${escapeHtml(line.name)}<small>${escapeHtml(`${quantity(line.quantity)} × ${figure(unit)}`)}</small></td><td>${escapeHtml(figure(Number(line.total)))}</td></tr>`;
    })
    .join('');
  const identity = [
    company?.address,
    company?.phone ? `Tél. : ${company.phone}` : '',
    company?.taxId ? `NINEA : ${company.taxId}` : '',
    company?.registrationNumber ? `RCCM : ${company.registrationNumber}` : '',
  ]
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
  const paid = data.type === 'ORDER' && !!data.method;
  const totals = [
    data.discount ? pair('Remise accordée (HT)', formatMoney(data.discount)) : '',
    pair(AMOUNT_LABEL[data.type], formatMoney(data.amount), true),
    Number(data.totalTax ?? 0) > 0 && data.type !== 'PAYMENT'
      ? pair('Dont TVA', formatMoney(data.totalTax ?? '0'))
      : '',
    data.orderTotal ? pair('Total de la commande', formatMoney(data.orderTotal)) : '',
    Number(data.totalTax ?? 0) > 0 && data.type === 'PAYMENT'
      ? pair('Dont TVA sur la commande', formatMoney(data.totalTax ?? '0'))
      : '',
    data.credited ? pair('Avoirs déduits', formatMoney(data.credited)) : '',
    data.remaining != null ? pair('Reste à payer', formatMoney(data.remaining)) : '',
    data.method ? pair('Mode de paiement', methodLabel(data.method)) : '',
  ].join('');
  return `<!doctype html><html lang="fr"><head><meta charset="UTF-8"><title>${escapeHtml(number)}</title><style>${STYLE}</style></head><body>
    <header><h1>${escapeHtml(company?.tradeName || company?.legalName || 'D-Solar and Agri')}</h1>${identity}</header>
    <div class="rule"></div><header><h2>TICKET DE CAISSE</h2><p>${escapeHtml(number)}</p></header>
    ${cancelled ? '<p class="banner">TICKET ANNULÉ - NON VALIDE</p>' : ''}<div class="rule"></div>
    <table class="info">${pair('Date', ticketDate(data.issuedAt))}${pair(ticketTypeLabel(data.type), data.reference)}${pair('Client', data.customer)}${pair('Caissier', data.cashier)}</table>
    <div class="rule"></div>
    <table class="items"><thead><tr><th>ARTICLE</th><th>MONTANT FCFA</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="rule"></div><table>${totals}</table><div class="rule"></div>
    <footer>${data.type === 'ORDER' && !paid ? '<p><strong>Ne vaut pas reçu de paiement</strong></p>' : ''}${paid ? '<p><strong>PAYÉ</strong></p>' : ''}<p>Merci de votre confiance</p></footer></body></html>`;
}
