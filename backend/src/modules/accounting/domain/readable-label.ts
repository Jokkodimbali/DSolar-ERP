const UUID = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * Le libellé enregistré garde l'identifiant complet (il sert à détecter les doublons) ;
 * à l'écran et sur papier on n'en montre que les huit premiers caractères, comme sur les reçus.
 */
export const readableLabel = (text: string): string =>
  text.replace(UUID, (_, start: string) => start.toUpperCase());
