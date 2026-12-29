import { Prisma } from '@prisma/client';
import { RejectNulPipe } from './reject-nul.pipe';
import { SafeExceptionFilter } from './safe-exception.filter';

function statusOf(exception: unknown): number {
  let status = 0;
  const adapter = {
    httpAdapter: {
      isHeadersSent: () => false,
      reply: (_response: unknown, _body: unknown, code: number) => (status = code),
      end: () => undefined,
    },
  };
  const request = { method: 'POST', path: '/x', baseUrl: '' };
  const host = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }) };
  new SafeExceptionFilter(adapter as never).catch(exception, host as never);
  return status;
}

const rawFailure = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('Raw query failed', {
    code: 'P2010',
    clientVersion: 'test',
    meta: { code },
  });

describe('SafeExceptionFilter', () => {
  it('traite un conflit entre transactions simultanées comme un 409', () => {
    expect(statusOf(rawFailure('40001'))).toBe(409);
    expect(statusOf(rawFailure('40P01'))).toBe(409);
    expect(statusOf(rawFailure('42601'))).toBe(500);
  });

  it('refuse une requête trop volumineuse avec un 413', () => {
    expect(statusOf(Object.assign(new Error('trop gros'), { type: 'entity.too.large', status: 413 }))).toBe(
      413,
    );
  });
});

describe('RejectNulPipe', () => {
  const pipe = new RejectNulPipe();

  it('refuse le caractère nul, y compris imbriqué', () => {
    expect(() => pipe.transform({ lines: [{ reason: 'a\u0000b' }] })).toThrow('caractère interdit');
    expect(() => pipe.transform('\u0000')).toThrow('caractère interdit');
  });

  it('laisse passer le reste sans le modifier', () => {
    const value = { name: 'Ndiaye & fils', quantity: 2, tags: [null] };
    expect(pipe.transform(value)).toBe(value);
  });
});
