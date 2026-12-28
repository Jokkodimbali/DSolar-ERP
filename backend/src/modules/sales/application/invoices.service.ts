import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { INVOICES_REPOSITORY, InvoicesRepository } from './invoices.port';
import { bestEffort } from './best-effort';
import { SalesRecordsService } from './sales-records.service';

@Injectable()
export class InvoicesService {
  constructor(
    @Inject(INVOICES_REPOSITORY) private readonly invoices: InvoicesRepository,
    private readonly records?: SalesRecordsService,
  ) {}

  list(actorId: string) {
    return this.invoices.list(actorId);
  }

  async get(id: string, actorId: string) {
    const invoice = await this.invoices.find(id, actorId);
    if (!invoice) throw new NotFoundException('Facture introuvable ou non autorisée.');
    return invoice;
  }

  createFromOrder(orderId: string, actorId: string) {
    return this.invoices.createFromOrder(orderId, actorId);
  }

  async issue(id: string, actorId: string) {
    const invoice = await this.invoices.issue(id, actorId);
    await bestEffort(this.records?.createTicket('INVOICE', id, actorId), `Ticket de la facture ${id}`);
    await bestEffort(this.records?.archive('INVOICE', id, actorId), `Archive de la facture ${id}`);
    return invoice;
  }

  cancel(id: string, actorId: string) {
    return this.invoices.cancel(id, actorId);
  }
}
