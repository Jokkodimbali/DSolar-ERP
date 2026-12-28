import { Injectable, signal } from '@angular/core';

export type ToastKind = 'success' | 'error' | 'info';
export interface ToastMessage {
  readonly id: number;
  readonly kind: ToastKind;
  readonly message: string;
  readonly createdAt: number;
  readonly source: 'api' | 'feedback';
  readonly persistent: boolean;
  readonly dedupeKey?: string;
}

export interface ToastOptions {
  readonly persistent?: boolean;
  readonly dedupeKey?: string;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly items = signal<readonly ToastMessage[]>([]);
  private nextId = 0;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  show(
    kind: ToastKind,
    message: string,
    source: 'api' | 'feedback' = 'feedback',
    options: ToastOptions = {},
  ): void {
    const value = message.trim();
    if (!value) return;
    if (kind === 'success') {
      for (const item of this.items()) if (item.kind === 'error') this.remove(item.id);
    }
    if (options.dedupeKey && this.items().some((item) => item.dedupeKey === options.dedupeKey)) return;
    const now = Date.now();
    const recent = options.dedupeKey
      ? undefined
      : this.items().find((item) => item.kind === kind && now - item.createdAt < 1_500);
    if (
      recent &&
      (recent.message === value || recent.message.includes(value) || value.includes(recent.message))
    ) {
      if (source === 'feedback' && recent.message !== value) this.replace(recent.id, value);
      return;
    }
    if (recent?.source === 'api' && source === 'feedback') {
      this.replace(recent.id, value);
      return;
    }
    const item: ToastMessage = {
      id: ++this.nextId,
      kind,
      message: value,
      createdAt: now,
      source,
      persistent: options.persistent ?? false,
      ...(options.dedupeKey ? { dedupeKey: options.dedupeKey } : {}),
    };
    const previous = this.items();
    if (previous.length >= 4 && !item.persistent) {
      const transient = previous.find((candidate) => !candidate.persistent);
      if (transient) this.remove(transient.id);
    }
    this.items.update((items) => [...items, item]);
    if (!item.persistent) this.expire(item.id, kind === 'error' ? 8_000 : 5_000);
  }

  dismiss(id: number): void {
    this.remove(id);
  }

  /** Une erreur appartient à la page qui l’a produite : elle ne doit pas suivre l’utilisateur. */
  dismissErrors(): void {
    for (const item of this.items()) if (item.kind === 'error') this.remove(item.id);
  }

  dismissStockAlerts(): void {
    for (const item of this.items()) {
      if (item.persistent && item.dedupeKey?.startsWith('stock-alert:')) this.remove(item.id);
    }
  }

  private remove(id: number): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this.items.update((items) => items.filter((item) => item.id !== id));
  }

  private replace(id: number, message: string): void {
    this.items.update((items) => items.map((item) => (item.id === id ? { ...item, message } : item)));
  }

  private expire(id: number, delay: number): void {
    this.timers.set(
      id,
      setTimeout(() => this.dismiss(id), delay),
    );
  }
}
