import { Injectable } from '@angular/core';
import { storeId } from '../../stores/domain/store.contract';
import { parsePendingCustomer, type PendingCustomer } from '../domain/customer.contract';
import { deliveryStorageKey, parseDeliveryInput, type DeliveryInput } from '../domain/delivery.contract';
import {
  parsePendingProforma,
  proformaStorageKey,
  type PendingProforma,
} from '../domain/pending-proforma.contract';
import {
  parseSalesDocumentDraft,
  salesDocumentActiveKindKey,
  salesDocumentDraftKey,
  type SalesDocumentDraft,
  type SalesDocumentKind,
} from '../domain/sales-document-draft.contract';

/**
 * Persistance par onglet (sessionStorage) des saisies de documents de vente :
 * brouillons, et opérations en attente rejouables avec la même clé après un rechargement.
 *
 * Les méthodes propagent les erreurs du navigateur (stockage indisponible, contenu illisible) :
 * l'appelant décide du message à afficher.
 */
@Injectable({ providedIn: 'root' })
export class SalesDocumentSessionStorage {
  // Brouillons de saisie ------------------------------------------------------

  /** Contenu brut du brouillon, lu avant toute modification du formulaire. */
  readDraftText(actor: string, kind: SalesDocumentKind): string | null {
    return sessionStorage.getItem(salesDocumentDraftKey(actor, kind));
  }

  /** Valide un brouillon lu par `readDraftText`. Lève une erreur s'il est illisible ou d'un autre type. */
  parseDraft(raw: string, kind: SalesDocumentKind): SalesDocumentDraft {
    const draft = parseSalesDocumentDraft(JSON.parse(raw));
    if (draft.kind !== kind) throw new Error('Type de brouillon incohérent.');
    return draft;
  }

  writeDraft(actor: string, draft: SalesDocumentDraft): void {
    sessionStorage.setItem(salesDocumentDraftKey(actor, draft.kind), JSON.stringify(draft));
    sessionStorage.setItem(salesDocumentActiveKindKey(actor), draft.kind);
  }

  removeDraft(actor: string, kind: SalesDocumentKind): void {
    sessionStorage.removeItem(salesDocumentDraftKey(actor, kind));
  }

  /** Supprime le brouillon et, s'il était le type actif, l'indicateur de type actif. */
  clearDraft(actor: string, kind: SalesDocumentKind): void {
    sessionStorage.removeItem(salesDocumentDraftKey(actor, kind));
    if (sessionStorage.getItem(salesDocumentActiveKindKey(actor)) === kind)
      sessionStorage.removeItem(salesDocumentActiveKindKey(actor));
  }

  /** Dernier type de document saisi dans l'onglet. */
  activeKind(actor: string): SalesDocumentKind | null {
    const kind = sessionStorage.getItem(salesDocumentActiveKindKey(actor));
    return kind === 'proforma' || kind === 'invoice' || kind === 'delivery' ? kind : null;
  }

  // Nouveau client en attente de création --------------------------------------

  pendingCustomerKey(actor: string): string {
    return 'dsolar.proforma.pending-customer.v1:' + storeId(actor);
  }

  readPendingCustomer(key: string): PendingCustomer | null {
    const raw = sessionStorage.getItem(key);
    return raw ? parsePendingCustomer(JSON.parse(raw)) : null;
  }

  writePendingCustomer(key: string, pending: PendingCustomer): void {
    sessionStorage.setItem(key, JSON.stringify(pending));
  }

  removePendingCustomer(key: string): void {
    sessionStorage.removeItem(key);
  }

  // Devis en attente d'envoi -------------------------------------------------

  readPendingProforma(actor: string): PendingProforma | null {
    const raw = sessionStorage.getItem(proformaStorageKey(actor));
    return raw ? parsePendingProforma(JSON.parse(raw)) : null;
  }

  writePendingProforma(actor: string, pending: PendingProforma): void {
    sessionStorage.setItem(proformaStorageKey(actor), JSON.stringify(pending));
  }

  removePendingProforma(actor: string): void {
    sessionStorage.removeItem(proformaStorageKey(actor));
  }

  // Bon de livraison en attente d'envoi --------------------------------------

  readPendingDelivery(actor: string, orderId: string): DeliveryInput | null {
    const raw = sessionStorage.getItem(deliveryStorageKey(actor, orderId));
    return raw ? parseDeliveryInput(JSON.parse(raw)) : null;
  }

  writePendingDelivery(actor: string, orderId: string, pending: DeliveryInput): void {
    sessionStorage.setItem(deliveryStorageKey(actor, orderId), JSON.stringify(pending));
  }

  removePendingDelivery(actor: string, orderId: string): void {
    sessionStorage.removeItem(deliveryStorageKey(actor, orderId));
  }
}
