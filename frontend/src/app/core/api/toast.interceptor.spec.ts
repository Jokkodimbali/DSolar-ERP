import '@angular/compiler';
import { HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ToastService } from '../../shared/ui/toast.service';
import { apiPath } from './api-contract';
import { toastInterceptor } from './toast.interceptor';

const send = (path: string): readonly string[] => {
  const toasts = new ToastService();
  const injector = Injector.create({ providers: [{ provide: ToastService, useValue: toasts }] });
  const request = new HttpRequest('POST', apiPath(path), {});
  const response = new HttpResponse({ status: 200, headers: new HttpHeaders() });
  runInInjectionContext(injector, () => toastInterceptor(request, () => of(response)).subscribe());
  const messages = toasts.items().map((toast) => toast.message);
  toasts.items().forEach((toast) => toasts.dismiss(toast.id));
  return messages;
};

describe('toastInterceptor', () => {
  it('confirme un enregistrement', () => {
    expect(send('/proformas')).toEqual(['Opération effectuée avec succès.']);
  });

  it('ne confirme rien quand la page lit seulement les tarifs', () => {
    expect(send('/products/commercial-options')).toEqual([]);
  });
});
