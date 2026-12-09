import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PurchaseOrdersRepository, PurchaseOrderInput } from './purchase-orders.repository';
import { validWholeQuantityNumber } from '../../inventory/domain/stock-quantity';

@Injectable()
export class PurchaseOrdersService {
  constructor(private readonly orders: PurchaseOrdersRepository) {}
  list() {
    return this.orders.list();
  }
  async get(id: string) {
    const order = await this.orders.find(id);
    if (!order) throw new NotFoundException('Commande fournisseur introuvable.');
    return order;
  }
  outstanding() {
    return this.orders.outstanding();
  }
  progress(id: string) {
    return this.orders.progress(id);
  }
  async create(input: PurchaseOrderInput, actorId?: string) {
    const number = input.number.trim().toUpperCase();
    if (!number || number.length > 100)
      throw new BadRequestException('Le numéro de commande doit contenir entre 1 et 100 caractères.');
    if (input.lines.length === 0 || input.lines.length > 100)
      throw new BadRequestException('La commande doit contenir entre 1 et 100 lignes.');
    const products = new Set<string>();
    for (const line of input.lines) {
      if (!validWholeQuantityNumber(line.quantity))
        throw new BadRequestException('La quantité doit être un entier strictement positif.');
      if (
        !Number.isFinite(line.unitCost) ||
        line.unitCost < 0 ||
        !/^\d+(?:\.\d{1,2})?$/.test(String(line.unitCost))
      )
        throw new BadRequestException('Coût unitaire invalide.');
      if (products.has(line.productId))
        throw new BadRequestException('Un produit ne peut figurer qu’une fois par commande.');
      products.add(line.productId);
    }
    return this.orders.create({ ...input, number }, actorId);
  }
  async cancel(id: string, actorId?: string) {
    const order = await this.get(id);
    if (order.status !== 'DRAFT')
      throw new ConflictException('Seule une commande brouillon peut être annulée.');
    return this.orders.cancel(id, actorId);
  }

  async confirm(id: string, actorId?: string) {
    const order = await this.get(id);
    if (order.status !== 'DRAFT')
      throw new ConflictException('Seule une commande brouillon peut être confirmée.');
    return this.orders.confirm(id, actorId);
  }
}
