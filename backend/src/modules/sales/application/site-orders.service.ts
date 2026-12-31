import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { calculateSalesLine } from '../domain/sales-pricing';
import { ProformasService } from './proformas.service';
import { SalesDocumentsService } from './sales-documents.service';

export interface SiteOrderInput {
  siteOrderId: string;
  customer: { name: string; email: string; phone?: string | null; address?: string | null };
  lines: { sku: string; quantity: number; unitPriceTtc: number }[];
}

export interface SiteOrderState {
  reference: string;
  number: string;
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
  /** Le stock est réservé ou sorti : le disponible publié par le catalogue en tient déjà compte. */
  reserved: boolean;
  invoiceNumber: string | null;
}

const RECEIVED = 'SITE_ORDER_RECEIVED';
const nameKey = (value: string) =>
  value
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Commandes passées sur le site public. Chacune devient un devis émis : un vendeur le valide,
 * livre et facture dans l’ERP comme n’importe quel autre.
 */
@Injectable()
export class SiteOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly proformas: ProformasService,
    private readonly documents: SalesDocumentsService,
  ) {}

  private async actorId(): Promise<string> {
    const email = process.env.SITE_ACTOR_EMAIL?.trim().toLowerCase();
    const actor = email
      ? await this.prisma.user.findFirst({
          where: {
            email: { equals: email, mode: 'insensitive' },
            status: 'ACTIVE',
            roles: { some: { role: { code: 'ADMIN' } } },
          },
          select: { id: true },
        })
      : null;
    if (!actor) throw new ServiceUnavailableException('Aucun compte administrateur n’est attribué au site.');
    return actor.id;
  }

  async receive(input: SiteOrderInput): Promise<SiteOrderState> {
    const actorId = await this.actorId();
    const known = await this.prisma.auditLog.findFirst({
      where: { action: RECEIVED, payload: { path: ['siteOrderId'], equals: input.siteOrderId } },
      select: { entityId: true },
    });
    if (known) return this.status(known.entityId);
    const lines = await this.pricedLines(input);
    const customerId = await this.customerId(input.customer, actorId);
    const created = (await this.proformas.create({ customerId, lines }, actorId)) as {
      id: string;
      number: string;
      total: { toString(): string };
    };
    await this.proformas.issue(created.id, actorId);
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: RECEIVED,
        entityType: 'Proforma',
        entityId: created.id,
        // Client, numéro et montant composent la notification envoyée aux administrateurs.
        payload: {
          siteOrderId: input.siteOrderId,
          customer: input.customer.name.trim(),
          number: created.number,
          amount: String(created.total),
        },
      },
    });
    return this.status(created.id);
  }

  /** Vérifie prix et stock au moment de la commande, puis répartit les quantités entre les magasins. */
  private async pricedLines(input: SiteOrderInput) {
    const skus = input.lines.map((line) => line.sku);
    if (new Set(skus).size !== skus.length) throw new BadRequestException('Produit en double.');
    const now = new Date();
    const [products, settings, firstStore] = await Promise.all([
      this.prisma.product.findMany({
        where: { sku: { in: skus }, active: true },
        include: {
          taxRegime: true,
          prices: {
            where: { validFrom: { lte: now }, OR: [{ validTo: null }, { validTo: { gt: now } }] },
            orderBy: { validFrom: 'desc' },
            take: 1,
          },
          stocks: { where: { store: { status: 'ACTIVE' } }, orderBy: { quantity: 'desc' } },
        },
      }),
      this.prisma.companySettings.findFirst({ orderBy: { revision: 'desc' } }),
      this.prisma.store.findFirst({
        where: { status: 'ACTIVE' },
        orderBy: { code: 'asc' },
        select: { id: true },
      }),
    ]);
    return input.lines.flatMap((line) => {
      const product = products.find((item) => item.sku === line.sku);
      const price = product?.prices[0];
      if (!product || !price) throw new ConflictException(`Le produit « ${line.sku} » n’est plus en vente.`);
      const taxRate = product.taxRegime?.rate ?? settings?.defaultTaxRate;
      if (!taxRate) throw new ConflictException('Aucun taux de TVA n’est défini.');
      const unit = calculateSalesLine({
        quantity: '1',
        unitPrice: price.salePrice.toFixed(2),
        discount: '0',
        taxRate: taxRate.toFixed(4),
      });
      if (Number(unit.total) !== line.unitPriceTtc)
        throw new ConflictException(
          `Le prix de « ${product.name} » a changé. Il sera mis à jour sur le site sous peu.`,
        );
      const lineFrom = (storeId: string, quantity: number) => ({
        productId: product.id,
        storeId,
        quantity,
        unitPrice: price.salePrice.toNumber(),
        discount: 0,
        taxRate: taxRate.toNumber(),
      });
      let remaining = line.quantity;
      const split = [];
      for (const stock of product.stocks) {
        const available = Math.floor(stock.quantity.minus(stock.reserved).toNumber());
        const quantity = Math.min(available, remaining);
        if (quantity <= 0) continue;
        split.push(lineFrom(stock.storeId, quantity));
        remaining -= quantity;
      }
      // Épuisé partout : le devis part quand même, à honorer au réassort.
      const backorderStore = product.stocks[0]?.storeId ?? firstStore?.id;
      if (!split.length && backorderStore) return [lineFrom(backorderStore, line.quantity)];
      if (remaining > 0) throw new ConflictException(`Stock insuffisant pour « ${product.name} ».`);
      return split;
    });
  }

  /**
   * La fiche existante n’est reprise que si le nom ET un moyen de contact concordent : l’e-mail saisi
   * sur le site n’est pas vérifié, et le devis affiche les coordonnées de la fiche.
   */
  private async customerId(customer: SiteOrderInput['customer'], actorId: string): Promise<string> {
    const email = customer.email.trim().toLowerCase();
    const phone = customer.phone?.trim() || null;
    const candidates = await this.prisma.customer.findMany({
      where: {
        OR: [{ email: { equals: email, mode: 'insensitive' } }, ...(phone ? [{ phone }] : [])],
      },
      select: { id: true, name: true },
    });
    const match = candidates.find((item) => nameKey(item.name) === nameKey(customer.name));
    if (match) return match.id;
    const created = await this.prisma.customer.create({
      data: { name: customer.name.trim(), email, phone, address: customer.address?.trim() || null },
    });
    await this.prisma.auditLog.create({
      data: { actorId, action: 'CUSTOMER_CREATED', entityType: 'Customer', entityId: created.id },
    });
    return created.id;
  }

  /** Seuls les devis reçus du site sont consultables avec la clé du site. */
  private async find(reference: string) {
    const received = await this.prisma.auditLog.findFirst({
      where: { action: RECEIVED, entityId: reference },
      select: { id: true },
    });
    const proforma = received
      ? await this.prisma.proforma.findUnique({
          where: { id: reference },
          include: { salesOrders: { include: { invoices: true } } },
        })
      : null;
    if (!proforma) throw new NotFoundException('Commande du site introuvable.');
    const order = proforma.salesOrders.find((item) => item.status !== 'CANCELLED');
    const invoice = order?.invoices.find((item) => item.status === 'ISSUED');
    return { proforma, order, invoice };
  }

  async status(reference: string): Promise<SiteOrderState> {
    const { proforma, order, invoice } = await this.find(reference);
    let status: SiteOrderState['status'] = 'pending';
    if (order?.status === 'DELIVERED') status = 'delivered';
    else if (order?.status === 'PARTIALLY_DELIVERED') status = 'shipped';
    else if (order?.paymentStatus === 'PAID') status = 'paid';
    else if (!order && (proforma.status === 'CANCELLED' || proforma.salesOrders.length)) status = 'cancelled';
    return {
      reference: proforma.id,
      number: proforma.number,
      status,
      reserved: !!order && order.status !== 'DRAFT',
      invoiceNumber: invoice?.number ?? null,
    };
  }

  /** La facture de l’ERP dès qu’elle est émise, sinon le devis. */
  async document(reference: string): Promise<Buffer> {
    const { proforma, invoice } = await this.find(reference);
    const actorId = await this.actorId();
    return invoice
      ? this.documents.download('INVOICE', invoice.id, actorId)
      : this.documents.download('PROFORMA', proforma.id, actorId);
  }
}
