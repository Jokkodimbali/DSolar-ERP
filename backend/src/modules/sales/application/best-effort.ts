import { Logger } from '@nestjs/common';

const logger = new Logger('SalesRecords');

/**
 * Le ticket et l'archive sont créés après l'enregistrement de l'opération : leur échec ne doit pas
 * faire croire qu'elle a échoué. Ils se récupèrent depuis les écrans Tickets et Archives PDF.
 */
export async function bestEffort(task: Promise<unknown> | undefined, context: string): Promise<void> {
  try {
    await task;
  } catch (error) {
    logger.error(context, error instanceof Error ? error.stack : String(error));
  }
}
