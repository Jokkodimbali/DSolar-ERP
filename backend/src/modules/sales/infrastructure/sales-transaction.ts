import { Prisma } from '@prisma/client';

/**
 * Transactions des ventes courantes : plusieurs vendeurs travaillent en même temps, une vente doit
 * attendre son tour plutôt qu’être rejetée. Sous ReadCommitted, la cohérence vient des verrous, donc
 * toute transaction qui utilise ces options doit :
 * - verrouiller d’abord le devis, la commande ou la facture (`FOR UPDATE`), puis seulement le lire ;
 * - modifier le stock par une mise à jour conditionnelle, dans l’ordre magasin puis produit.
 * Paiements et mouvements verrouillent en plus la période comptable (`ledger_touch_open_period`).
 */
export const SALES_TRANSACTION = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
} as const;
