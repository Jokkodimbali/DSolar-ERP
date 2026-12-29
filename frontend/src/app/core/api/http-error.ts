import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { parseErrorMessage } from './api-contract';
export class RetryRequiredError extends Error {
  constructor() {
    super('Votre session a été renouvelée. Vérifiez l’état de l’opération avant de la confirmer à nouveau.');
  }
}
export function errorMessage(error: unknown): string {
  if (error instanceof TimeoutError)
    return 'L’application met trop de temps à répondre. Réessayez dans quelques instants.';
  if (error instanceof RetryRequiredError) return error.message;
  if (error instanceof HttpErrorResponse) return parseErrorMessage(error.error as unknown, error.status);
  return 'Réponse inattendue. Réessayez ou contactez un administrateur.';
}
/** Refus certain du serveur : rien n’est enregistré, la saisie peut être corrigée sans risque de doublon. */
export function isRefused(error: unknown): boolean {
  return error instanceof HttpErrorResponse && (error.status === 400 || error.status === 409);
}
