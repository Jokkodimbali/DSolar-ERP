import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { apiPath } from '../../../core/api/api-contract';
import { parseIdentity } from '../domain/auth.contract';

@Injectable({ providedIn: 'root' })
export class ProfileApi {
  private readonly http = inject(HttpClient);
  me() {
    return this.http.get<unknown>(apiPath('/auth/me')).pipe(map(parseIdentity));
  }

  updateMe(input: {
    fullName: string;
    email: string;
    currentPassword: string;
    newPassword?: string;
    confirmNewPassword?: string;
  }) {
    const payload = {
      fullName: input.fullName,
      email: input.email,
      currentPassword: input.currentPassword,
      ...(input.newPassword || input.confirmNewPassword
        ? { newPassword: input.newPassword, confirmNewPassword: input.confirmNewPassword }
        : {}),
    };
    return this.http.patch<unknown>(apiPath('/auth/me'), payload).pipe(map(parseIdentity));
  }
}
