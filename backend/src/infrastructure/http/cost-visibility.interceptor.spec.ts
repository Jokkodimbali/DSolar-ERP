import { of, firstValueFrom } from 'rxjs';
import { CostVisibilityInterceptor, withoutCosts } from './cost-visibility.interceptor';

const context = (seesCosts?: boolean) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ seesCosts }) }) }) as never;
const run = (seesCosts: boolean | undefined, body: unknown) =>
  firstValueFrom(new CostVisibilityInterceptor().intercept(context(seesCosts), { handle: () => of(body) }));

describe('visibilité des coûts d’achat', () => {
  const date = new Date('2026-01-02T00:00:00Z');
  const body = {
    items: [{ salePrice: '1500', purchasePrice: '950', validFrom: date }],
    valuation: { expectedValue: '10' },
    lines: [{ unitCost: '2', costSource: 'PERIOD_CMP', costEffectiveAt: date, expectedValue: '4' }],
  };

  it('efface les coûts pour un compte sans gestion du stock', async () => {
    expect(await run(false, body)).toEqual({
      items: [{ salePrice: '1500', purchasePrice: null, validFrom: date }],
      valuation: null,
      lines: [{ unitCost: null, costSource: null, costEffectiveAt: null, expectedValue: null }],
    });
    expect(body.items[0]!.purchasePrice).toBe('950');
  });

  it('laisse la réponse intacte pour les autres et sur les routes publiques', async () => {
    expect(await run(true, body)).toBe(body);
    expect(await run(undefined, body)).toBe(body);
  });

  it('ne touche pas aux fichiers', () => {
    const file = Buffer.from('pdf');
    expect(withoutCosts(file)).toBe(file);
  });
});
