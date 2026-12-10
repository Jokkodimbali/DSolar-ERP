export const COMPANY_SETTINGS = Symbol('COMPANY_SETTINGS');

export interface CompanySettingsInput {
  legalName: string;
  tradeName: string;
  taxId: string;
  registrationNumber: string;
  legalForm: string;
  shareCapital?: string;
  address: string;
  phone: string;
  additionalPhones?: string[];
  email: string;
  website: string;
  logoUrl: string;
  stampUrl: string;
  signatureUrl: string;
  bankName: string;
  bankAccount: string;
  documentFooter: string;
  timeZone?: string;
  defaultTaxRate: string;
  notificationsEnabled: boolean;
  lowStockThreshold: number;
}

export interface CompanySettingsRevision extends CompanySettingsInput {
  id: string;
  revision: number;
  createdAt: Date;
}

export type CompanyDocumentBrand = Pick<
  CompanySettingsInput,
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

export interface CompanySettingsPort {
  current(actorId: string): Promise<CompanySettingsRevision | null>;
  applicationPreferences(): Promise<{
    timeZone: string;
    lowStockThreshold: number;
    notificationsEnabled: boolean;
  }>;
  documentBrand(): Promise<CompanyDocumentBrand | null>;
  save(
    actorId: string,
    expectedRevision: number,
    input: CompanySettingsInput,
  ): Promise<CompanySettingsRevision>;
}
