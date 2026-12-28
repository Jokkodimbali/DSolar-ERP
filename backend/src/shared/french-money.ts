/** Montant lisible dans un message : milliers séparés, centimes affichés seulement s'ils existent. */
export function francs(value: { toFixed(decimals: number): string } | string): string {
  const [whole, cents] = (typeof value === 'string' ? value : value.toFixed(2)).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return grouped + (cents && /[1-9]/.test(cents) ? ',' + cents : '') + ' FCFA';
}
