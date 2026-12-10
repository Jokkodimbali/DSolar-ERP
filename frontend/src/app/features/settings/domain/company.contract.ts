import { isRecord } from '../../../core/api/api-contract';
import { storeId } from '../../stores/domain/store.contract';

export const companyFields = [
  { key: 'legalName', label: 'Raison sociale', max: 180, group: 'identity' },
  { key: 'tradeName', label: 'Nom commercial', max: 180, group: 'identity' },
  { key: 'legalForm', label: 'Forme juridique', max: 100, group: 'identity' },
  { key: 'shareCapital', label: 'Capital social (FCFA)', max: 20, group: 'identity' },
  { key: 'taxId', label: 'NINEA / identifiant fiscal', max: 80, group: 'identity' },
  { key: 'registrationNumber', label: 'Registre du commerce', max: 100, group: 'identity' },
  { key: 'address', label: 'Adresse', max: 500, group: 'contact' },
  { key: 'phone', label: 'Téléphone', max: 60, group: 'contact' },
  { key: 'email', label: 'Adresse électronique', max: 254, group: 'contact' },
  { key: 'website', label: 'Site internet (HTTPS)', max: 300, group: 'contact' },
  { key: 'bankName', label: 'Banque', max: 180, group: 'documents' },
  { key: 'bankAccount', label: 'Compte bancaire', max: 180, group: 'documents' },
  { key: 'documentFooter', label: 'Pied de page des documents', max: 500, group: 'documents' },
  { key: 'timeZone', label: 'Fuseau horaire IANA', max: 80, group: 'preferences' },
] as const;
export type CompanyField = (typeof companyFields)[number]['key'];
export const phoneDigits = (phone: string): string => phone.replace(/\D/g, '');
export const validAdditionalPhone = (phone: string): boolean =>
  /^[+()\d\s.-]{7,30}$/.test(phone.trim()) && phoneDigits(phone).length >= 7;
export type CompanyInput = Record<CompanyField, string> & {
  additionalPhones?: string[];
  defaultTaxRate: string;
  logoUrl: string;
  stampUrl: string;
  signatureUrl: string;
  notificationsEnabled: boolean;
  lowStockThreshold: number;
};
export interface CompanySettings {
  revision: number;
  input: CompanyInput;
}

export interface ApplicationPreferences {
  timeZone: string;
  lowStockThreshold: number;
  notificationsEnabled: boolean;
}

export function parseApplicationPreferences(value: unknown): ApplicationPreferences {
  if (!isRecord(value)) return invalid();
  const timeZone = value['timeZone'];
  const lowStockThreshold = value['lowStockThreshold'];
  const notificationsEnabled = value['notificationsEnabled'];
  if (
    typeof timeZone !== 'string' ||
    typeof lowStockThreshold !== 'number' ||
    typeof notificationsEnabled !== 'boolean' ||
    !Number.isInteger(lowStockThreshold) ||
    lowStockThreshold < 0 ||
    lowStockThreshold > 1_000_000
  )
    return invalid();
  try {
    new Intl.DateTimeFormat('fr-SN', { timeZone });
  } catch {
    return invalid();
  }
  return { timeZone, lowStockThreshold, notificationsEnabled };
}

export type CompanyBrand = Pick<
  CompanyInput,
  | 'legalName'
  | 'tradeName'
  | 'legalForm'
  | 'shareCapital'
  | 'taxId'
  | 'registrationNumber'
  | 'address'
  | 'phone'
  | 'additionalPhones'
  | 'email'
  | 'website'
  | 'logoUrl'
  | 'stampUrl'
  | 'signatureUrl'
  | 'bankName'
  | 'bankAccount'
  | 'documentFooter'
  | 'timeZone'
>;

function invalid(): never {
  throw new Error('Paramètres de l’entreprise invalides.');
}

export function logoPath(value: unknown): string {
  if (value === '') return '';
  if (typeof value !== 'string' || !value.startsWith('/api/v1/media/images/')) return invalid();
  return '/api/v1/media/images/' + storeId(value.slice('/api/v1/media/images/'.length));
}

export const companyImagePath = logoPath;

export function blankCompany(): CompanyInput {
  return {
    legalName: '',
    tradeName: '',
    legalForm: '',
    shareCapital: '',
    taxId: '',
    registrationNumber: '',
    address: '',
    phone: '',
    additionalPhones: [],
    email: '',
    website: '',
    bankName: '',
    bankAccount: '',
    documentFooter: '',
    timeZone: 'Africa/Dakar',
    logoUrl: '',
    stampUrl: '',
    signatureUrl: '',
    notificationsEnabled: true,
    lowStockThreshold: 5,
    defaultTaxRate: '18.0000',
  };
}

export function blankCompanyBrand(): CompanyBrand {
  return {
    legalName: '',
    tradeName: '',
    legalForm: '',
    shareCapital: '',
    taxId: '',
    registrationNumber: '',
    address: '',
    phone: '',
    additionalPhones: [],
    email: '',
    website: '',
    logoUrl: '',
    stampUrl: '',
    signatureUrl: '',
    bankName: '',
    bankAccount: '',
    documentFooter: '',
    timeZone: 'Africa/Dakar',
  };
}

export function companyInput(value: unknown, requireName = true): CompanyInput {
  if (!isRecord(value)) return invalid();
  const result = blankCompany();
  for (const field of companyFields) {
    const raw = field.key === 'shareCapital' ? (value[field.key] ?? '') : value[field.key];
    if (typeof raw !== 'string' || raw.length > field.max) return invalid();
    result[field.key] = raw.trim();
  }
  result.shareCapital = result.shareCapital.replace(/\s/g, '');
  if (!/^\d{0,15}$/.test(result.shareCapital))
    throw new Error('Le capital social doit être un nombre entier en FCFA.');
  if (requireName && !result.legalName) throw new Error('La raison sociale est obligatoire.');
  const additionalPhones = value['additionalPhones'] ?? [];
  if (!Array.isArray(additionalPhones) || additionalPhones.length > 5) return invalid();
  result.additionalPhones = additionalPhones.map((phone: unknown) => {
    if (typeof phone !== 'string' || !validAdditionalPhone(phone))
      throw new Error('Saisissez des numéros de téléphone supplémentaires valides.');
    return phone.trim();
  });
  const phones = [result.phone, ...result.additionalPhones].filter(Boolean);
  if (new Set(phones.map(phoneDigits)).size !== phones.length)
    throw new Error('Les numéros de téléphone doivent être distincts.');
  if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email))
    throw new Error('L’adresse électronique est invalide.');
  if (result.website) {
    try {
      const url = new URL(result.website);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
    } catch {
      throw new Error('Le site internet doit utiliser HTTPS sans identifiants.');
    }
  }
  if (!result.timeZone) result.timeZone = 'Africa/Dakar';
  try {
    new Intl.DateTimeFormat('fr-SN', { timeZone: result.timeZone });
  } catch {
    throw new Error('Le fuseau horaire est invalide.');
  }
  result.logoUrl = logoPath(value['logoUrl']);
  result.stampUrl = companyImagePath(value['stampUrl'] ?? '');
  result.signatureUrl = companyImagePath(value['signatureUrl'] ?? '');
  const threshold = value['lowStockThreshold'];
  const notifications = value['notificationsEnabled'];
  if (
    typeof threshold !== 'number' ||
    !Number.isInteger(threshold) ||
    threshold < 0 ||
    threshold > 1000000 ||
    typeof notifications !== 'boolean'
  )
    return invalid();
  result.lowStockThreshold = threshold;
  result.notificationsEnabled = notifications;
  const defaultTaxRate = value['defaultTaxRate'] ?? '18.0000';
  if (typeof defaultTaxRate !== 'string' || ![0, 18].includes(Number(defaultTaxRate.replace(',', '.'))))
    throw new Error('Le taux de TVA doit être de 0 % ou 18 %.');
  const [taxWhole = '0', taxFraction = ''] = defaultTaxRate.replace(',', '.').split('.');
  result.defaultTaxRate = taxWhole + '.' + taxFraction.padEnd(4, '0');
  return result;
}

export function parseCompany(value: unknown): CompanySettings {
  if (value === null) return { revision: 0, input: blankCompany() };
  if (!isRecord(value)) return invalid();
  const revision = value['revision'];
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1 || revision > 2147483647)
    return invalid();
  return { revision, input: companyInput(value) };
}

export function parseCompanyBrand(value: unknown): CompanyBrand {
  if (value === null) return blankCompanyBrand();
  if (!isRecord(value)) return invalid();
  const input = companyInput(
    {
      ...blankCompany(),
      ...value,
      notificationsEnabled: true,
      lowStockThreshold: 5,
    },
    false,
  );
  return {
    legalName: input.legalName,
    tradeName: input.tradeName,
    legalForm: input.legalForm,
    shareCapital: input.shareCapital,
    taxId: input.taxId,
    registrationNumber: input.registrationNumber,
    address: input.address,
    phone: input.phone,
    additionalPhones: input.additionalPhones,
    email: input.email,
    website: input.website,
    logoUrl: input.logoUrl,
    stampUrl: input.stampUrl,
    signatureUrl: input.signatureUrl,
    bankName: input.bankName,
    bankAccount: input.bankAccount,
    documentFooter: input.documentFooter,
    timeZone: input.timeZone,
  };
}

export function parseCompanyImage(value: unknown): string {
  if (!isRecord(value) || (value['mimeType'] !== 'image/png' && value['mimeType'] !== 'image/jpeg'))
    return invalid();
  const path = logoPath(value['url']);
  if (!path || path !== '/api/v1/media/images/' + storeId(value['id'])) return invalid();
  return path;
}

export const parseLogo = parseCompanyImage;
