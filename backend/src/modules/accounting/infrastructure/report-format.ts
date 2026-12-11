/** Mise en forme commune aux exports PDF et Excel. */
export interface ReportCompany {
  name: string;
  legalName: string;
  legalForm: string;
  taxId: string;
  registrationNumber: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  footer: string;
  timeZone: string;
  logo: { data: Uint8Array; mimeType: string } | null;
}

export const NAVY = '17343C';
export const TEAL = '147D72';
export const PALE = 'EAF3F1';
export const MUTED = '62747A';

export function clean(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[^\u0020-\u00ff]/g, '?');
}

export function xml(value: string): string {
  return clean(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function pdfHex(value: string): string {
  return Array.from(clean(value), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

export function date(value: Date, timeZone = 'Africa/Dakar'): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  }).format(value);
}

export function companyContact(company: ReportCompany): string {
  return [company.address, company.phone, company.email, company.website].filter(Boolean).join(' · ');
}

export function amount(value: string): string {
  const [whole, decimals = '00'] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${decimals ? `,${decimals}` : ''} FCFA`;
}

export function centsNumber(value: string): string {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) return '0';
  const [whole, fraction = ''] = value.split('.');
  const digits = (fraction + '00').slice(0, 2);
  return `${whole}.${digits}`;
}
