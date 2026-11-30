import { randomBytes } from 'node:crypto';

const REFERENCE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function newProformaReference(): string {
  let suffix = '';
  while (suffix.length < 5) {
    for (const byte of randomBytes(8)) {
      if (byte < 252) suffix += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
      if (suffix.length === 5) break;
    }
  }
  return 'PF-' + suffix;
}

export function isProformaReference(value: string): boolean {
  return /^PF-[A-Z0-9]{5}$/.test(value) || /^PF-[0-9A-F]{8}-(?:[0-9A-F]{4}-){3}[0-9A-F]{12}$/.test(value);
}
