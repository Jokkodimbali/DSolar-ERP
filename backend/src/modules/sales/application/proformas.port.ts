export interface ProformaInput {
  number?: string;
  customerId: string;
  expiresAt?: string;
  /** Montant HT de l’installation. Absent : on garde l’existant. Réservé à l’administrateur. */
  installation?: number;
  /** Lignes affichées au vendeur : si elles ont changé, un collègue a modifié le devis entre-temps. */
  seenLineIds?: string[];
  lines: Array<{
    productId: string;
    storeId: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    taxRate: number;
  }>;
}
export interface SiteProformaOrigin {
  siteOrderId: string;
  customer: string;
  deliveryAddress: string | null;
}

export const PROFORMAS_REPOSITORY = Symbol('PROFORMAS_REPOSITORY');
export interface ProformasRepository {
  list(actorId: string): Promise<unknown[]>;
  find(id: string, actorId: string): Promise<{ status: string; expiresAt: Date | null } | null>;
  create(input: ProformaInput, actorId: string, site?: SiteProformaOrigin): Promise<unknown>;
  issue(id: string, actorId: string): Promise<unknown>;
  update(id: string, input: ProformaInput, actorId: string): Promise<unknown>;
  transition(
    id: string,
    from: string,
    to: 'ACCEPTED' | 'CANCELLED' | 'EXPIRED',
    actorId: string,
  ): Promise<unknown>;
}
