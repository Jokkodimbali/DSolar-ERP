import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CommercialDocument,
  CompanyDocumentIdentity,
  SalesDocument,
  SalesPdfPort,
} from '../application/sales-documents.port';
import { preparePdfImage } from '../../../shared/pdf-image';
import { formatPdfDate as date, numberFr, quantityFr, renderCommercialPdf } from './commercial-pdf';
import { RecordContent, renderRecordPdf } from './record-pdf';

const APPLICATION_LOGO = preparePdfImage(
  readFileSync(join(__dirname, 'assets', 'd-solar-and-agri.png')),
  'image/png',
);

function companyIdentity(document: SalesDocument): CompanyDocumentIdentity {
  const configured = document.company;
  const legalName = configured?.legalName.trim() ?? '';
  return {
    legalName,
    tradeName: configured?.tradeName.trim() || legalName,
    taxId: configured?.taxId.trim() ?? '',
    registrationNumber: configured?.registrationNumber.trim() ?? '',
    legalForm: configured?.legalForm.trim() ?? '',
    shareCapital: configured?.shareCapital?.trim() ?? '',
    address: configured?.address.trim() ?? '',
    phone: configured?.phone.trim() ?? '',
    additionalPhones: configured?.additionalPhones ?? [],
    email: configured?.email.trim() ?? '',
    website: configured?.website.trim() ?? '',
    bankName: configured?.bankName.trim() ?? '',
    bankAccount: configured?.bankAccount.trim() ?? '',
    documentFooter: configured?.documentFooter.trim() ?? '',
    timeZone: configured?.timeZone?.trim() || undefined,
    stampUrl: configured?.stampUrl?.trim() || undefined,
    signatureUrl: configured?.signatureUrl?.trim() || undefined,
  };
}

const TITLES = {
  INVOICE: 'FACTURE',
  PROFORMA: 'DEVIS PRO FORMA',
  DELIVERY: 'BON DE LIVRAISON',
  PAYMENT: 'JUSTIFICATIF DE PAIEMENT',
  CREDIT_NOTE: 'AVOIR CLIENT',
};

const STATUS: Record<string, string> = {
  DRAFT: 'BROUILLON - NON VALIDE',
  ISSUED: 'ÉMIS',
  ACCEPTED: 'ACCEPTÉ',
  CANCELLED: 'ANNULÉ - NON VALIDE',
  EXPIRED: 'EXPIRÉ - NON VALIDE',
  CONFIRMED: 'CONFIRMÉ',
  RECEIVED: 'ENCAISSÉ',
  REVERSED: 'CONTREPASSÉ - NON VALIDE',
};

/** Les factures sont au féminin, les autres documents au masculin. */
const INVOICE_STATUS: Record<string, string> = { ISSUED: 'ÉMISE', CANCELLED: 'ANNULÉE - NON VALIDE' };

/** Un identifiant technique complet est illisible : on en garde les huit premiers caractères. */
function shortReference(document: SalesDocument): string {
  const uuid = /([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(document.number);
  if (!uuid) return document.number;
  const prefix = document.number.slice(0, uuid.index) || (document.kind === 'PAYMENT' ? 'REC-' : '');
  return prefix + uuid[1].toUpperCase();
}

const METHODS: Record<string, string> = {
  CASH: 'Espèces',
  WAVE: 'Wave',
  ORANGE_MONEY: 'Orange Money',
  MOBILE_MONEY: 'Paiement mobile',
  OTHER: 'Autre mode de règlement',
  BANK_TRANSFER: 'Virement bancaire',
  CHECK: 'Chèque',
  CHEQUE: 'Chèque',
};

function isCommercialDocument(document: SalesDocument): document is CommercialDocument {
  return document.kind === 'INVOICE' || document.kind === 'PROFORMA';
}

type RecordDocument = Exclude<SalesDocument, { kind: 'INVOICE' | 'PROFORMA' }>;

const money = (value: string) => numberFr(value) + ' FCFA';
const sum = (values: string[]) =>
  values.reduce((total, value) => total + Math.round(Number(value) * 1000), 0) / 1000;

function recordContent(document: RecordDocument, footerNote: string): RecordContent {
  const { customer } = document;
  const base = {
    customer: {
      name: customer.name,
      details: [
        document.deliveryAddress ? 'Adresse de livraison : ' + document.deliveryAddress : '',
        customer.address ? 'Adresse : ' + customer.address : '',
        customer.phone ? 'Téléphone : ' + customer.phone : '',
        customer.taxId ? 'NINEA : ' + customer.taxId : '',
      ].filter(Boolean),
    },
  };
  const notes = footerNote ? [footerNote] : [];
  switch (document.kind) {
    case 'DELIVERY':
      return {
        ...base,
        references: [['Commande', document.orderNumber]],
        columns: [
          { title: 'DÉSIGNATION', width: 283 },
          { title: 'MAGASIN', width: 165 },
          { title: 'QUANTITÉ', width: 75, align: 'right' },
        ],
        rows: document.lines.map((line) => ({
          cells: [line.name, line.store, quantityFr(line.quantity)],
          detail: 'Réf. ' + line.sku,
        })),
        totals: [
          ['Total des quantités', quantityFr(sum(document.lines.map((line) => line.quantity)).toFixed(3))],
        ],
        notes: ['Marchandise à vérifier à la réception. Les prix figurent sur la facture.', ...notes],
        signatures: 'delivery',
      };
    case 'PAYMENT':
      return {
        ...base,
        references: [
          ['Commande', document.orderNumber],
          ['Versement n°', String(document.installmentNumber)],
          ...(document.externalReference
            ? ([['Référence externe', document.externalReference]] as [string, string][])
            : []),
        ],
        columns: [
          { title: 'OPÉRATION', width: 253 },
          { title: 'MODE DE RÈGLEMENT', width: 150 },
          { title: 'MONTANT', width: 120, align: 'right' },
        ],
        rows: [
          {
            cells: [
              'Règlement de la commande ' + document.orderNumber,
              METHODS[document.method] ?? document.method,
              money(document.amount),
            ],
          },
          ...document.reversals.map((row) => ({
            cells: [
              'Contrepassation du ' + date(row.createdAt, document.company?.timeZone),
              '',
              '-' + money(row.amount),
            ],
          })),
        ],
        totals: [['MONTANT ENREGISTRÉ', money(document.amount)]],
        notes: [
          ...(document.reversals.length ? ['Ce justificatif ne prouve plus un encaissement actif.'] : []),
          'Justificatif interne du règlement enregistré ; ne remplace pas la facture.',
          ...notes,
        ],
        signatures: 'company',
      };
    case 'CREDIT_NOTE':
      return {
        ...base,
        references: [
          ['Facture d’origine', document.invoiceNumber],
          ['Motif', document.reason],
        ],
        columns: [
          { title: 'DÉSIGNATION', width: 253 },
          { title: 'MONTANT HT', width: 90, align: 'right' },
          { title: 'TVA', width: 80, align: 'right' },
          { title: 'MONTANT TTC', width: 100, align: 'right' },
        ],
        rows: document.lines.map((line) => ({
          cells: [
            line.name,
            numberFr(line.netAmount),
            numberFr(line.taxAmount),
            numberFr(sum([line.netAmount, line.taxAmount]).toFixed(2)),
          ],
          detail: 'Réf. ' + line.sku,
        })),
        totals: [
          ...(document.netAmount === null
            ? []
            : ([['TOTAL HT', money(document.netAmount)]] as [string, string][])),
          ...(document.taxAmount === null
            ? []
            : ([['TOTAL TVA', money(document.taxAmount)]] as [string, string][])),
          ['TOTAL TTC', money(document.amount)],
        ],
        notes: [
          ...(document.netAmount === null || document.taxAmount === null
            ? ['Ventilation historique non renseignée.']
            : []),
          'Avoir financier ; aucun mouvement de stock implicite.',
          ...notes,
        ],
        signatures: 'company',
      };
  }
}

@Injectable()
export class SalesPdfRenderer implements SalesPdfPort {
  render(document: SalesDocument): Buffer {
    const title = TITLES[document.kind];
    const status =
      (document.kind === 'INVOICE' ? INVOICE_STATUS[document.status] : undefined) ??
      STATUS[document.status] ??
      document.status;
    const company = companyIdentity(document);
    const invalid = ['DRAFT', 'CANCELLED', 'EXPIRED', 'REVERSED'].includes(document.status);
    const heading = invalid ? title + ' - NON VALIDE' : title;
    const logo = document.logo
      ? preparePdfImage(document.logo.data, document.logo.mimeType)
      : APPLICATION_LOGO;
    const stamp = document.stamp ? preparePdfImage(document.stamp.data, document.stamp.mimeType) : undefined;
    const signature = document.signature
      ? preparePdfImage(document.signature.data, document.signature.mimeType)
      : undefined;
    if (isCommercialDocument(document)) {
      return Buffer.from(
        renderCommercialPdf(document, company, title, status, logo, stamp, signature),
        'ascii',
      );
    }
    return Buffer.from(
      renderRecordPdf(
        company,
        heading,
        status,
        shortReference(document),
        date(document.issuedAt, document.company?.timeZone),
        recordContent(document, company.documentFooter),
        logo,
        document.kind === 'DELIVERY' ? undefined : stamp,
        document.kind === 'DELIVERY' ? undefined : signature,
      ),
      'ascii',
    );
  }
}
