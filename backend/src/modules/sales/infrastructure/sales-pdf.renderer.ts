import { Injectable } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompanyDocumentIdentity, SalesDocument, SalesPdfPort } from '../application/sales-documents.port';
import { preparePdfImage } from '../../../shared/pdf-image';
import { renderTextPdf } from './text-pdf';

const DEFAULT_COMPANY = {
  legalName: 'D-Solar and Agri Sarl',
  tradeName: 'D-Solar and Agri Sarl',
  taxId: '012685254',
  registrationNumber: 'SN FTK 2025 B 2072',
  legalForm: 'SARL',
  address: 'Ville de Passy, Département de Foundiougne, En face du grand Marché, BP 5008',
  phone: '+221 77 792 5804',
  email: 'd-solarandagri@outlook.com',
  website: 'https://www.d-solarandagri.com/',
  bankName: '',
  bankAccount: '',
  documentFooter: 'Capital social : 1 million FCFA',
  timeZone: 'Africa/Dakar',
} as const;

const DEFAULT_LOGO = readFileSync(join(__dirname, 'assets', 'd-solar-and-agri.png'));

function companyIdentity(document: SalesDocument): CompanyDocumentIdentity {
  const configured = document.company;
  return {
    legalName: configured?.legalName?.trim() || DEFAULT_COMPANY.legalName,
    tradeName: configured?.tradeName?.trim() || DEFAULT_COMPANY.tradeName,
    taxId: configured?.taxId?.trim() || DEFAULT_COMPANY.taxId,
    registrationNumber: configured?.registrationNumber?.trim() || DEFAULT_COMPANY.registrationNumber,
    legalForm: configured?.legalForm?.trim() || DEFAULT_COMPANY.legalForm,
    address: configured?.address?.trim() || DEFAULT_COMPANY.address,
    phone: configured?.phone?.trim() || DEFAULT_COMPANY.phone,
    email: configured?.email?.trim() || DEFAULT_COMPANY.email,
    website: configured?.website?.trim() || DEFAULT_COMPANY.website,
    bankName: configured?.bankName?.trim() || DEFAULT_COMPANY.bankName,
    bankAccount: configured?.bankAccount?.trim() || DEFAULT_COMPANY.bankAccount,
    documentFooter: configured?.documentFooter?.trim() || DEFAULT_COMPANY.documentFooter,
    timeZone: configured?.timeZone?.trim() || DEFAULT_COMPANY.timeZone,
  };
}

const TITLES = {
  INVOICE: 'FACTURE',
  PROFORMA: 'PROFORMA',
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

function date(value: Date | null, timeZone = 'Africa/Dakar'): string {
  return value
    ? new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone,
      }).format(value)
    : 'Non émis';
}

function numberFr(value: string): string {
  const [whole, decimals] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (decimals === undefined ? '' : ',' + decimals);
}

function detail(document: SalesDocument): string[] {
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
          'Quantité : ' + numberFr(line.quantity),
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
    default:
      return [
        ...(document.expiresAt
          ? ['Expiration : ' + date(document.expiresAt, document.company?.timeZone)]
          : []),
        '',
        'DÉTAIL DES PRODUITS (FCFA / XOF)',
        ...document.lines.flatMap((line, index) => [
          '',
          index + 1 + '. ' + line.sku + ' | ' + line.name,
          'Quantité : ' + numberFr(line.quantity) + ' | Prix unitaire HT : ' + numberFr(line.unitPrice),
          'Remise HT : ' + numberFr(line.discount) + ' | TVA : ' + numberFr(line.taxRate) + ' %',
          ...(line.taxAmount === undefined ? [] : ['Montant TVA : ' + numberFr(line.taxAmount)]),
          'Total ligne TTC : ' + numberFr(line.total),
        ]),
        '',
        ...(document.totalHt === undefined ? [] : ['TOTAL HT : ' + numberFr(document.totalHt) + ' FCFA']),
        ...(document.totalTax === undefined ? [] : ['TOTAL TVA : ' + numberFr(document.totalTax) + ' FCFA']),
        'TOTAL TTC : ' + numberFr(document.totalTtc) + ' FCFA',
      ];
  }
}

@Injectable()
export class SalesPdfRenderer implements SalesPdfPort {
  render(document: SalesDocument): Buffer {
    const title = TITLES[document.kind];
    const status = STATUS[document.status] ?? document.status;
    const company = companyIdentity(document);
    const legalForm = company.legalName
      .toLocaleLowerCase('fr')
      .endsWith(company.legalForm.toLocaleLowerCase('fr'))
      ? ''
      : company.legalForm;
    const rows = [
      company.legalName,
      company.tradeName !== company.legalName ? company.tradeName : '',
      legalForm,
      company.taxId ? 'NINEA : ' + company.taxId : '',
      company.registrationNumber ? 'RCCM : ' + company.registrationNumber : '',
      company.address,
      company.phone,
      company.email,
      company.website,
      'Statut : ' + status,
      'Date : ' + date(document.issuedAt, document.company?.timeZone),
      '',
      'CLIENT : ' + document.customer.name,
      ...(document.customer.address ? ['Adresse : ' + document.customer.address] : []),
      ...(document.customer.taxId ? ['Identifiant fiscal : ' + document.customer.taxId] : []),
      ...(document.customer.phone ? ['Téléphone : ' + document.customer.phone] : []),
      '',
      ...detail(document),
      ...(document.kind === 'INVOICE' || document.kind === 'PROFORMA'
        ? [
            company.bankName ? 'Banque : ' + company.bankName : '',
            company.bankAccount ? 'Compte : ' + company.bankAccount : '',
          ].filter(Boolean)
        : []),
      ...(company.documentFooter ? [company.documentFooter] : []),
      '',
      'Document interne généré depuis les données enregistrées.',
      'Libellés et coordonnées issus des fiches actuelles.',
    ];
    // Short warning on every page, within the fixed-width heading area.
    const invalid = ['DRAFT', 'CANCELLED', 'EXPIRED', 'REVERSED'].includes(document.status);
    const heading = invalid ? title + ' - NON VALIDE' : title;
    const logo = document.logo
      ? preparePdfImage(document.logo.data, document.logo.mimeType)
      : preparePdfImage(DEFAULT_LOGO, 'image/png');
    return Buffer.from(renderTextPdf(heading, rows, logo, document.number), 'ascii');
  }
}
