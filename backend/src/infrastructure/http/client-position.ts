import { AsyncLocalStorage } from 'node:async_hooks';

export const CLIENT_POSITION_HEADER = 'x-client-position';

const current = new AsyncLocalStorage<string>();
const DECIMAL = /^-?\d{1,7}(\.\d{1,8})?$/;

/** « latitude;longitude;précision en mètres », ou `undefined` si la valeur est inexploitable. */
export function parseClientPosition(header: unknown): string | undefined {
  if (typeof header !== 'string') return undefined;
  const parts = header.split(';');
  if (parts.length !== 3 || !parts.every((part) => DECIMAL.test(part))) return undefined;
  const [latitude, longitude, accuracy] = parts.map(Number) as [number, number, number];
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) return undefined;
  return `${latitude};${longitude};${accuracy}`;
}

export function currentClientPosition(): string | undefined {
  return current.getStore();
}

export function runWithClientPosition<T>(position: string, work: () => T): T {
  return current.run(position, work);
}

export function clientPositionMiddleware(
  request: { headers: Record<string, unknown> },
  _response: unknown,
  next: () => void,
): void {
  const position = parseClientPosition(request.headers[CLIENT_POSITION_HEADER]);
  if (position) runWithClientPosition(position, next);
  else next();
}
