import { Prisma } from '@prisma/client';

const ATTEMPTS = 6;
/** Pause avant le 2e essai ; elle double ensuite, avec une part de hasard. */
const FIRST_DELAY_MS = 50;

/**
 * Relance une transaction sérialisable rejetée parce qu’une autre écriture l’a croisée.
 * Rien n’a été enregistré lors de l’essai rejeté : le rejouer ne crée aucun doublon.
 */
export async function retryWriteConflict<T>(transaction: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transaction();
    } catch (error: unknown) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034';
      if (!conflict || attempt === ATTEMPTS) throw error;
      const delay = FIRST_DELAY_MS * 2 ** (attempt - 1) * (1 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
