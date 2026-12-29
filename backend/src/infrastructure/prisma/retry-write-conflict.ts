import { Prisma } from '@prisma/client';

const ATTEMPTS = 6;
/** Pause avant le 2e essai ; elle double ensuite, avec une part de hasard. */
const FIRST_DELAY_MS = 50;

/**
 * Écriture rejetée par PostgreSQL parce qu’une autre l’a croisée. Une requête SQL directe
 * (`SELECT … FOR UPDATE`) remonte ce rejet en P2010 (40001 ou 40P01), les autres en P2034,
 * et un interblocage (40P01) hors SQL direct arrive sans code Prisma.
 */
export function isWriteConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientUnknownRequestError)
    return /code: "(?:40001|40P01)"/.test(error.message);
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2034' ||
      (error.code === 'P2010' && ['40001', '40P01'].includes(String(error.meta?.code))))
  );
}

/**
 * Relance une transaction sérialisable rejetée parce qu’une autre écriture l’a croisée.
 * Rien n’a été enregistré lors de l’essai rejeté : le rejouer ne crée aucun doublon.
 */
export async function retryWriteConflict<T>(transaction: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transaction();
    } catch (error: unknown) {
      if (!isWriteConflict(error) || attempt === ATTEMPTS) throw error;
      const delay = FIRST_DELAY_MS * 2 ** (attempt - 1) * (1 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
