import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, switchMap } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import {
  deliveryKey,
  matchesDelivery,
  parseDelivery,
  parseDeliveryPage,
  parseDeliveryProgress,
  type DeliveryAction,
  type DeliveryInput,
  type DeliveryUpdateInput,
} from '../domain/delivery.contract';

function milli(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
}

@Injectable({ providedIn: 'root' })
export class DeliveriesApi {
  private readonly http = inject(HttpClient);

  private path(orderId: string): string {
    return apiPath('/sales-orders/' + storeId(orderId) + '/deliveries');
  }
  progress(orderId: string) {
    return this.http
      .get<unknown>(this.path(orderId) + '/progress')
      .pipe(map((row) => parseDeliveryProgress(row, orderId)));
  }
  search(orderId: string, page: number) {
    return this.http
      .get<unknown>(apiPath('/deliveries/search'), { params: { orderId: storeId(orderId), page, limit: 10 } })
      .pipe(map((row) => parseDeliveryPage(row, orderId)));
  }
  get(orderId: string, deliveryId: string) {
    const path = this.path(orderId) + '/' + storeId(deliveryId);
    return this.http.get<unknown>(path).pipe(
      map((row) => {
        const note = parseDelivery(row, orderId);
        if (note.id !== deliveryId) throw new Error('Identifiant de bon incohérent.');
        return note;
      }),
    );
  }
  create(orderId: string, input: DeliveryInput) {
    return this.http.post<unknown>(this.path(orderId), input).pipe(
      map((row) => {
        const note = parseDelivery(row, orderId);
        if (!matchesDelivery(note, input)) throw new Error('Bon enregistré différent de la demande.');
        return note;
      }),
    );
  }
  update(orderId: string, deliveryId: string, input: DeliveryUpdateInput) {
    const path = this.path(orderId) + '/' + storeId(deliveryId);
    return this.http.put<unknown>(path, input).pipe(
      map((row) => {
        const note = parseDelivery(row, orderId);
        const matches =
          note.id === deliveryId &&
          note.status === 'DRAFT' &&
          note.lines.length === input.lines.length &&
          input.lines.every((line) =>
            note.lines.some(
              (saved) =>
                deliveryKey(saved) === deliveryKey(line) && milli(saved.quantity) === milli(line.quantity),
            ),
          );
        if (!matches) throw new Error('Modification du bon non vérifiée.');
        return note;
      }),
    );
  }
  action(orderId: string, deliveryId: string, action: DeliveryAction) {
    const path = this.path(orderId) + '/' + storeId(deliveryId);
    return this.http.post<unknown>(path + '/' + action, {}).pipe(
      switchMap(() => this.http.get<unknown>(path)),
      map((row) => {
        const note = parseDelivery(row, orderId);
        if (note.id !== deliveryId || note.status !== (action === 'confirm' ? 'CONFIRMED' : 'CANCELLED'))
          throw new Error('État du bon non confirmé.');
        return note;
      }),
    );
  }
}
