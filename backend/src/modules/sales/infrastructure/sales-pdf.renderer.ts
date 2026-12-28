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
import { renderRecordPdf } from './record-pdf';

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

function detail(document: Exclude<SalesDocument, { kind: 'INVOICE' | 'PROFORMA' }>): string[] {
  switch (document.kind) {
    case 'DELIVERY':
      return [
        'Commande : ' + document.orderNumber,
        '',
        'DÉTAIL DES PRODUITS',
        ...document.lines.flatMap((line, index) => [
          '',
          index + 1 + '. ' + line.sku + ' | ' + line.name,
          'Magasin : ' + line.store,
          'Quantité : ' + quantityFr(line.quantity),
        ]),
        '',
        'Réceptionnaire : __________________________',
        'Date et signature : ________________________',
      ];
    case 'PAYMENT':
      return [
        'Commande : ' + document.orderNumber,
        'N° historique du versement : ' + document.installmentNumber,
        'Mode de règlement : ' + (METHODS[document.method] ?? document.method),
        ...(document.externalReference ? ['Référence externe : ' + document.externalReference] : []),
        '',
        'MONTANT ENREGISTRÉ : ' + numberFr(document.amount) + ' FCFA',
        ...document.reversals.map(
          (row) =>
            'Contrepassation du ' +
            date(row.createdAt, document.company?.timeZone) +
            ' : ' +
            numberFr(row.amount) +
            ' FCFA',
        ),
        ...(document.reversals.length ? ['Ce justificatif ne prouve plus un encaissement actif.'] : []),
        '',
        'Justificatif interne du règlement enregistré ; ne remplace pas la facture.',
      ];
    case 'CREDIT_NOTE':
      return [
        'Facture d’origine : ' + document.invoiceNumber,
        'Motif : ' + document.reason,
        '',
        ...document.lines.flatMap((line) => [
          line.sku + ' | ' + line.name,
          'HT crédité : ' + numberFr(line.netAmount) + ' | TVA créditée : ' + numberFr(line.taxAmount),
        ]),
        '',
        ...(document.netAmount === null
          ? ['Ventilation HT historique non renseignée.']
          : ['TOTAL HT : ' + numberFr(document.netAmount) + ' FCFA']),
        ...(document.taxAmount === null
          ? ['Ventilation TVA historique non renseignée.']
          : ['TOTAL TVA : ' + numberFr(document.taxAmount) + ' FCFA']),
        'TOTAL TTC : ' + numberFr(document.amount) + ' FCFA',
        'Avoir financier ; aucun mouvement de stock implicite.',
      ];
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
    if (isCommercialDocument(document)) {
      const stamp = document.stamp
        ? preparePdfImage(document.stamp.data, document.stamp.mimeType)
        : undefined;
      const signature = document.signature
        ? preparePdfImage(document.signature.data, document.signature.mimeType)
        : undefined;
      return Buffer.from(
        renderCommercialPdf(document, company, title, status, logo, stamp, signature),
        'ascii',
      );
    }
    const rows = [
      'CLIENT : ' + document.customer.name,
      ...(document.customer.address ? ['Adresse : ' + document.customer.address] : []),
      ...(document.customer.taxId ? ['NINEA : ' + document.customer.taxId] : []),
      ...(document.customer.phone ? ['Téléphone : ' + document.customer.phone] : []),
      '',
      ...detail(document),
      ...(company.documentFooter ? ['', company.documentFooter] : []),
      '',
      'Document interne généré depuis les données enregistrées.',
      'Libellés et coordonnées issus des fiches actuelles.',
    ];
    return Buffer.from(
      renderRecordPdf(
        company,
        heading,
        status,
        shortReference(document),
        date(document.issuedAt, document.company?.timeZone),
        rows,
        logo,
      ),
      'ascii',
    );
  }
}
