const REFERENCE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function newProformaReference(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return 'PF-' + Array.from(bytes, (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]).join('');
}
