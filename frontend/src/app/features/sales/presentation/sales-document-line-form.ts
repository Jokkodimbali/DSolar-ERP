import { FormControl, FormGroup, Validators } from '@angular/forms';
import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';
import type { LineDraft, SaleOption } from '../domain/proforma.contract';
import { isPositiveQuantity, scaled } from '../domain/sales-document-pricing';

/** Ligne de document de vente : produit, magasin, quantité, prix, remise et TVA. */
export function lineForm(line?: Partial<LineDraft>) {
  const field = (value = '') =>
    new FormControl(value, { nonNullable: true, validators: [Validators.required] });
  return new FormGroup({
    productId: field(line?.productId),
    storeId: field(line?.storeId),
    quantity: new FormControl(line?.quantity ?? '1', {
      nonNullable: true,
      validators: [
        Validators.required,
        (control) => (isPositiveQuantity(control.value) ? null : { positiveQuantity: true }),
      ],
    }),
    unitPrice: field(line?.unitPrice),
    discount: field(line?.discount ?? '0'),
    taxRate: field(line?.taxRate),
  });
}

export type SalesLineForm = ReturnType<typeof lineForm>;

/** Ligne pré-remplie depuis le catalogue : premier magasin avec du stock, prix et TVA du produit. */
export function catalogueLine(option: SaleOption): SalesLineForm {
  const stocks = option.stocks ?? [];
  const store = stocks.find((stock) => Number(stock.available) > 0) ?? stocks[0];
  return lineForm({
    productId: option.id,
    storeId: store?.storeId ?? '',
    quantity: '1',
    unitPrice: option.salePrice ?? '',
    discount: '0',
    taxRate: option.taxRate ?? '',
  });
}

/**
 * Applique magasin, prix et TVA d'un produit à une ligne.
 * Avec `replaceValues`, les valeurs saisies sont remplacées ; sinon seuls les champs vides sont complétés.
 * Retourne `true` si la ligne a changé.
 */
export function applyCommercialOptionToLine(
  line: SalesLineForm,
  option: SaleOption,
  replaceValues: boolean,
): boolean {
  if (line.controls.productId.value !== option.id) return false;
  const stocks = option.stocks ?? [];
  const available = stocks.filter((stock) => Number(stock.available) > 0);
  const currentStore = stocks.find((stock) => stock.storeId === line.controls.storeId.value);
  const selectedStore =
    available.find((stock) => stock.storeId === line.controls.storeId.value) ??
    available[0] ??
    currentStore ??
    stocks[0];
  const nextStoreId =
    replaceValues || !line.controls.storeId.value
      ? (selectedStore?.storeId ?? '')
      : line.controls.storeId.value;
  const nextUnitPrice =
    replaceValues || !line.controls.unitPrice.value
      ? (option.salePrice ?? '')
      : line.controls.unitPrice.value;
  const nextTaxRate =
    option.taxRate === null || option.taxRate === undefined
      ? ''
      : replaceValues || !line.controls.taxRate.value
        ? option.taxRate
        : line.controls.taxRate.value;
  const changed =
    nextStoreId !== line.controls.storeId.value ||
    nextUnitPrice !== line.controls.unitPrice.value ||
    nextTaxRate !== line.controls.taxRate.value;
  if (changed)
    line.patchValue(
      { storeId: nextStoreId, unitPrice: nextUnitPrice, taxRate: nextTaxRate },
      { emitEvent: false },
    );
  return changed;
}

/**
 * Remonte le prix unitaire au prix catalogue s'il lui est inférieur.
 * Le serveur refuse toute vente sous le prix catalogue en vigueur. Retourne `true` si la ligne a changé.
 */
export function raiseToCataloguePrice(line: SalesLineForm, option: SaleOption): boolean {
  if (line.controls.productId.value !== option.id || !option.salePrice) return false;
  const catalogue = scaled(option.salePrice, 2, 16);
  const current = scaled(line.controls.unitPrice.value, 2, 16);
  if (catalogue === null || (current !== null && current >= catalogue)) return false;
  line.controls.unitPrice.setValue(option.salePrice, { emitEvent: false });
  return true;
}

/** Identifiants produits transmis par le catalogue dans l'état de navigation (100 au maximum, sans doublon). */
export function catalogueProductIds(state: unknown): string[] {
  if (!isRecord(state) || !Array.isArray(state['catalogueProductIds'])) return [];
  const ids: string[] = [];
  for (const value of state['catalogueProductIds']) {
    if (typeof value !== 'string') continue;
    try {
      ids.push(storeId(value));
    } catch {
      continue;
    }
  }
  return [...new Set(ids)].slice(0, 100);
}

/** Valeur `datetime-local` (heure locale) d'une date ISO. */
export function toDateTimeLocal(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}
