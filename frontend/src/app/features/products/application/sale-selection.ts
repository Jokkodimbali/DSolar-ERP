import { Injectable, signal } from '@angular/core';
import type { Product } from '../domain/product.contract';

// Partagée entre les sections du catalogue : une vente peut mêler solaire, électricité, etc.
@Injectable({ providedIn: 'root' })
export class SaleSelection {
  readonly items = signal<Product[]>([]);
  private owner = '';

  ownedBy(userId: string): void {
    if (userId !== this.owner) this.items.set([]);
    this.owner = userId;
  }
}
