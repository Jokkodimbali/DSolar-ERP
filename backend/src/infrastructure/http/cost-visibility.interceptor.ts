import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, Observable } from 'rxjs';

/** Coûts d’achat et valorisations : réservés à ceux qui gèrent le stock. */
const COST_KEYS = new Set([
  'purchasePrice',
  'unitCost',
  'costSource',
  'costEffectiveAt',
  'expectedValue',
  'countedValue',
  'valuation',
]);

/** Met les coûts à `null` dans les objets simples ; dates, décimaux et fichiers restent tels quels. */
export function withoutCosts(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutCosts);
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype)
    return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, COST_KEYS.has(key) ? null : withoutCosts(entry)]),
  );
}

@Injectable()
export class CostVisibilityInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { seesCosts } = context.switchToHttp().getRequest<{ seesCosts?: boolean }>();
    return seesCosts === false ? next.handle().pipe(map(withoutCosts)) : next.handle();
  }
}
