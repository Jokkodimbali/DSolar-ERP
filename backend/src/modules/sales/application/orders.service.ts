import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ORDERS_REPOSITORY, OrdersRepository } from './orders.port';
import { bestEffort } from './best-effort';
import { SalesRecordsService } from './sales-records.service';

@Injectable()
export class OrdersService {
  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly orders: OrdersRepository,
    private readonly records?: SalesRecordsService,
  ) {}

  list(actorId: string) {
    return this.orders.list(actorId);
  }

  async get(id: string, actorId: string) {
    const order = await this.orders.find(id, actorId);
    if (!order) throw new NotFoundException('Commande introuvable ou non autorisée.');
    return order;
  }

  cancel(id: string, actorId: string) {
    return this.orders.cancel(id, actorId);
  }

  confirm(id: string, actorId: string) {
    return this.orders.confirm(id, actorId);
  }

  async convert(proformaId: string, actorId: string) {
    const order = (await this.orders.convert(proformaId, actorId)) as { id: string };
    await bestEffort(
      this.records?.createTicket('ORDER', order.id, actorId),
      `Ticket de la commande ${order.id}`,
    );
    return order;
  }

  async validate(proformaId: string, actorId: string) {
    const order = (await this.orders.validate(proformaId, actorId)) as { id: string };
    await bestEffort(
      this.records?.archive('PROFORMA', proformaId, actorId),
      `Archive PDF du devis ${proformaId}`,
    );
    await bestEffort(
      this.records?.createTicket('ORDER', order.id, actorId),
      `Ticket de la commande ${order.id}`,
    );
    return order;
  }
}
