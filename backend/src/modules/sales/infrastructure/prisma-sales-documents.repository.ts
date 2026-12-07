import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { accessibleActiveStoreIds } from '../../../infrastructure/prisma/store-access';
import { SalesDocument, SalesDocumentKind, SalesDocumentsPort } from '../application/sales-documents.port';

const companySettingsFields = {
  legalName: true,
  tradeName: true,
  taxId: true,
  registrationNumber: true,
  legalForm: true,
  address: true,
  phone: true,
  additionalPhones: true,
  email: true,
  website: true,
  bankName: true,
  bankAccount: true,
  documentFooter: true,
  logoUrl: true,
  stampUrl: true,
  signatureUrl: true,
  timeZone: true,
} as const;
const companySettings = { select: companySettingsFields } as const;
type CompanySettingsRecord = Prisma.CompanySettingsGetPayload<{
  select: typeof companySettingsFields;
}>;

const customer = { select: { name: true, address: true, taxId: true, phone: true, email: true } } as const;
const product = { select: { name: true, sku: true } } as const;
const line = {
  quantity: true,
  unitPrice: true,
  discount: true,
  taxRate: true,
  lineTotal: true,
  product,
} as const;

type Line = {
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  product: { name: string; sku: string };
};

function documentLine(value: Line) {
  return {
    sku: value.product.sku,
    name: value.product.name,
    quantity: value.quantity.toFixed(3),
    unitPrice: value.unitPrice.toFixed(2),
    discount: value.discount.toFixed(2),
    taxRate: value.taxRate.toFixed(4),
    total: value.lineTotal.toFixed(2),
  };
}

function scaledDecimal(value: Prisma.Decimal, scale: number): bigint {
  const [whole = '0', fraction = ''] = value.toString().split('.');
  return BigInt(whole) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0').slice(0, scale));
}

function roundedRatio(value: bigint, divisor: bigint): bigint {
  return (value + divisor / 2n) / divisor;
}

function moneyFromCents(value: bigint): string {
  const whole = value / 100n;
  const fraction = String(value % 100n).padStart(2, '0');
  return whole.toString() + '.' + fraction;
}

@Injectable()
export class PrismaSalesDocumentsRepository implements SalesDocumentsPort {
  constructor(private readonly prisma: PrismaService) {}

  private companyForDocument(
    tx: Prisma.TransactionClient | PrismaService,
    snapshot: CompanySettingsRecord | null,
    status: string,
  ): Promise<CompanySettingsRecord | null> {
    if (snapshot || status !== 'DRAFT') return Promise.resolve(snapshot);
    return tx.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: companySettingsFields,
    });
  }

  private async image(tx: Prisma.TransactionClient | PrismaService, url: string | undefined, kind: string) {
    if (
      !url ||
      !/^\/api\/v1\/media\/images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url)
    )
      return null;
    const id = url.split('/').pop();
    if (!id) return null;
    return tx.imageAsset.findFirst({
      where: { id, kind },
      select: { mimeType: true, data: true },
    });
  }

  private async companyImages(
    tx: Prisma.TransactionClient | PrismaService,
    company: CompanySettingsRecord | null | undefined,
  ) {
    const [logo, stamp, signature] = await Promise.all([
      this.image(tx, company?.logoUrl, 'COMPANY_LOGO'),
      this.image(tx, company?.stampUrl, 'COMPANY_STAMP'),
      this.image(tx, company?.signatureUrl, 'COMPANY_SIGNATURE'),
    ]);
    return { logo, stamp, signature };
  }

  async find(
    kind: SalesDocumentKind,
    id: string,
    actorId: string,
    orderId?: string,
  ): Promise<SalesDocument | null> {
    const tx = this.prisma;
    const visibleStoreIds = await accessibleActiveStoreIds(tx, actorId);
    if (!visibleStoreIds.length) return null;
    const scope = {
      lines: {
        some: {},
        every: { storeId: { in: visibleStoreIds } },
      },
    };
    if (kind === 'PROFORMA') {
      const item = await tx.proforma.findFirst({
        where: { id, lines: { some: {}, every: { storeId: { in: visibleStoreIds } } } },
        select: {
          number: true,
          status: true,
          issuedAt: true,
          expiresAt: true,
          total: true,
          customer,
          companySettings,
          lines: { select: { ...line, storeId: true }, orderBy: { id: 'asc' } },
        },
      });
      if (!item) return null;
      const company = await this.companyForDocument(tx, item.companySettings, item.status);
      const storeIds = [...new Set(item.lines.map((row) => row.storeId))];
      const stores = storeIds.length
        ? await tx.store.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true } })
        : [];
      const storeNames = new Map(stores.map((store) => [store.id, store.name]));
      const totals = item.lines.reduce(
        (sum, row) => {
          const quantity = scaledDecimal(row.quantity, 3);
          const unitPrice = scaledDecimal(row.unitPrice, 2);
          const discount = scaledDecimal(row.discount, 2);
          const taxRate = scaledDecimal(row.taxRate, 4);
          const lineHt = roundedRatio(quantity * unitPrice - discount * 1000n, 1000n);
          const lineTax = roundedRatio(lineHt * taxRate, 1_000_000n);
          return { ht: sum.ht + lineHt, tax: sum.tax + lineTax };
        },
        { ht: 0n, tax: 0n },
      );
      const status =
        item.status === 'ISSUED' && item.expiresAt && item.expiresAt <= new Date() ? 'EXPIRED' : item.status;
      return {
        kind,
        ...(await this.companyImages(tx, company)),
        company,
        number: item.number,
        status,
        issuedAt: item.issuedAt,
        expiresAt: item.expiresAt,
        customer: item.customer,
        lines: item.lines.map((row) => ({
          ...documentLine(row),
          store: storeNames.get(row.storeId) ?? row.storeId,
        })),
        totalHt: moneyFromCents(totals.ht),
        totalTax: moneyFromCents(totals.tax),
        totalTtc: item.total.toFixed(2),
      };
    }
    if (kind === 'DELIVERY') {
      if (!orderId) return null;
      const item = await tx.deliveryNote.findFirst({
        where: { id, orderId, order: scope, ...scope },
        select: {
          number: true,
          status: true,
          deliveredAt: true,
          companySettings,
          order: { select: { number: true, customer } },
          lines: {
            select: { quantity: true, product, store: { select: { name: true, code: true } } },
            orderBy: { id: 'asc' },
          },
        },
      });
      if (!item) return null;
      const company = await this.companyForDocument(tx, item.companySettings, item.status);
      return {
        kind,
        ...(await this.companyImages(tx, company)),
        company,
        number: item.number,
        status: item.status,
        issuedAt: item.deliveredAt,
        customer: item.order.customer,
        orderNumber: item.order.number,
        lines: item.lines.map((row) => ({
          sku: row.product.sku,
          name: row.product.name,
          quantity: row.quantity.toFixed(3),
          store: row.store.code + ' - ' + row.store.name,
        })),
      };
    }
    if (kind === 'PAYMENT') {
      if (!orderId) return null;
      const item = await tx.payment.findFirst({
        where: { id, orderId, order: scope },
        select: {
          id: true,
          installmentNumber: true,
          amount: true,
          method: true,
          externalReference: true,
          receivedAt: true,
          companySettings,
          order: { select: { number: true, customer } },
          reversals: { select: { amount: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
        },
      });
      if (!item) return null;
      return {
        kind,
        ...(await this.companyImages(tx, item.companySettings)),
        company: item.companySettings,
        number: item.id,
        status: item.reversals.length ? 'REVERSED' : 'RECEIVED',
        issuedAt: item.receivedAt,
        customer: item.order.customer,
        orderNumber: item.order.number,
        installmentNumber: item.installmentNumber,
        amount: item.amount.toFixed(2),
        method: item.method,
        externalReference: item.externalReference,
        reversals: item.reversals.map((row) => ({
          amount: row.amount.toFixed(2),
          createdAt: row.createdAt,
        })),
      };
    }
    if (kind === 'CREDIT_NOTE') {
      const item = await tx.creditNote.findFirst({
        where: { id, invoice: { status: 'ISSUED', order: scope } },
        select: {
          number: true,
          issuedAt: true,
          reason: true,
          amount: true,
          netAmount: true,
          taxAmount: true,
          invoice: { select: { number: true, customer, companySettings } },
          lines: {
            select: { netAmount: true, taxAmount: true, invoiceLine: { select: { product } } },
            orderBy: { id: 'asc' },
          },
        },
      });
      if (!item) return null;
      return {
        kind,
        ...(await this.companyImages(tx, item.invoice.companySettings)),
        company: item.invoice.companySettings,
        number: item.number,
        status: item.issuedAt ? 'ISSUED' : 'DRAFT',
        issuedAt: item.issuedAt,
        customer: item.invoice.customer,
        invoiceNumber: item.invoice.number,
        reason: item.reason,
        amount: item.amount.toFixed(2),
        netAmount: item.netAmount?.toFixed(2) ?? null,
        taxAmount: item.taxAmount?.toFixed(2) ?? null,
        lines: item.lines.map((row) => ({
          sku: row.invoiceLine.product.sku,
          name: row.invoiceLine.product.name,
          netAmount: row.netAmount.toFixed(2),
          taxAmount: row.taxAmount.toFixed(2),
        })),
      };
    }
    const item = await tx.invoice.findFirst({
      where: { id, order: scope },
      select: {
        number: true,
        status: true,
        issuedAt: true,
        customer,
        companySettings,
        totalHt: true,
        totalTax: true,
        totalTtc: true,
        lines: { select: { ...line, taxAmount: true }, orderBy: { id: 'asc' } },
      },
    });
    if (!item) return null;
    const company = await this.companyForDocument(tx, item.companySettings, item.status);
    return {
      kind,
      ...(await this.companyImages(tx, company)),
      company,
      number: item.number,
      status: item.status,
      issuedAt: item.issuedAt,
      customer: item.customer,
      lines: item.lines.map((row) => ({ ...documentLine(row), taxAmount: row.taxAmount.toFixed(2) })),
      totalHt: item.totalHt.toFixed(2),
      totalTax: item.totalTax.toFixed(2),
      totalTtc: item.totalTtc.toFixed(2),
    };
  }
}
