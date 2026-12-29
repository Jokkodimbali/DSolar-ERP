import { BadRequestException } from '@nestjs/common';
import { CommercialSearchService } from './commercial-search.service';

describe('CommercialSearchService', () => {
  const search = jest.fn();
  const service = new CommercialSearchService({ search });

  beforeEach(() => search.mockReset());

  it('liste les clients sans commercial responsable', () => {
    service.search('customers', 'admin', { page: 1, limit: 10, status: 'UNASSIGNED' });
    expect(search).toHaveBeenCalledWith('customers', 'admin', { page: 1, limit: 10, status: 'UNASSIGNED' });
  });

  it('refuse un autre statut ou un filtre de document pour les clients', () => {
    expect(() => service.search('customers', 'admin', { status: 'DRAFT' })).toThrow(BadRequestException);
    expect(() => service.search('customers', 'admin', { storeId: 'store-1' })).toThrow(
      'Ces filtres ne sont pas disponibles pour les clients.',
    );
    expect(() => service.search('orders', 'admin', { commercialId: 'awa' })).toThrow(
      'Le filtre par commercial est réservé aux clients.',
    );
    expect(search).not.toHaveBeenCalled();
  });
});
