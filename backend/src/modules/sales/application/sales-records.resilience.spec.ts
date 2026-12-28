import { Logger } from '@nestjs/common';
import { InvoicesRepository } from './invoices.port';
import { InvoicesService } from './invoices.service';
import { OrdersRepository } from './orders.port';
import { OrdersService } from './orders.service';
import { PaymentsRepository } from './payments.port';
import { PaymentsService } from './payments.service';
import { SalesRecordsService } from './sales-records.service';

describe('Une panne de ticket ou d’archive n’annule pas l’opération enregistrée', () => {
  const failing = {
    ticketIfPaid: jest.fn().mockRejectedValue(new Error('panne')),
    archive: jest.fn().mockRejectedValue(new Error('panne')),
  } as unknown as SalesRecordsService;
  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));

  it('rend le règlement enregistré', async () => {
    const repository = { record: jest.fn().mockResolvedValue({ id: 'p' }) } as unknown as PaymentsRepository;
    await expect(new PaymentsService(repository, failing).record('o', 'a', {} as never)).resolves.toEqual({
      id: 'p',
    });
  });

  it('rend la commande validée', async () => {
    const repository = { validate: jest.fn().mockResolvedValue({ id: 'o' }) } as unknown as OrdersRepository;
    await expect(new OrdersService(repository, failing).validate('d', 'a')).resolves.toEqual({ id: 'o' });
  });

  it('rend la facture émise', async () => {
    const repository = { issue: jest.fn().mockResolvedValue({ id: 'f' }) } as unknown as InvoicesRepository;
    await expect(new InvoicesService(repository, failing).issue('f', 'a')).resolves.toEqual({ id: 'f' });
  });
});
