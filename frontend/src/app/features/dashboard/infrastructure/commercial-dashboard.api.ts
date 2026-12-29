import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import { parseCommercialSnapshot, type CommercialGoalInput } from '../domain/commercial-dashboard.contract';

@Injectable({ providedIn: 'root' })
export class CommercialDashboardApi {
  private readonly http = inject(HttpClient);

  dashboard(month: string, commercialId: string) {
    return this.http
      .get<unknown>(apiPath('/commercial/dashboard'), {
        params: { month, ...(commercialId ? { commercialId } : {}) },
      })
      .pipe(map(parseCommercialSnapshot));
  }

  setGoal(commercialId: string, input: CommercialGoalInput) {
    return this.http.put<unknown>(apiPath('/commercial/goals/' + storeId(commercialId)), input);
  }

  assignCustomer(customerId: string, commercialId: string) {
    return this.http.put<unknown>(apiPath('/commercial/customers/' + storeId(customerId) + '/responsible'), {
      commercialId: storeId(commercialId),
    });
  }

  /** Dates au format AAAA-MM-JJ, sans heure. */
  createReminder(input: { customerId: string; orderId?: string; dueAt: string; note: string }) {
    return this.http.post<unknown>(apiPath('/commercial/reminders'), input);
  }

  completeReminder(id: string) {
    return this.http.patch<unknown>(apiPath('/commercial/reminders/' + storeId(id) + '/complete'), {});
  }

  setDueDate(orderId: string, dueAt: string) {
    return this.http.patch<unknown>(apiPath('/commercial/orders/' + storeId(orderId) + '/due'), { dueAt });
  }
}
