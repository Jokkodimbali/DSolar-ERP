import { Prisma } from '@prisma/client';

const DEFAULT_TIME_ZONE = 'Africa/Dakar';

export interface CompanyDocumentBrand {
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

export async function loadCompanyDocumentBrand(tx: Prisma.TransactionClient): Promise<CompanyDocumentBrand> {
  const settings = await tx.companySettings.findFirst({
    orderBy: { revision: 'desc' },
    select: {
      legalName: true,
      tradeName: true,
      legalForm: true,
      taxId: true,
      registrationNumber: true,
      address: true,
      phone: true,
      email: true,
      website: true,
      logoUrl: true,
      documentFooter: true,
      timeZone: true,
    },
  });
  const logoId = settings?.logoUrl.match(
    /^\/api\/v1\/media\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  )?.[1];
  const logo = logoId
    ? await tx.imageAsset.findFirst({
        where: { id: logoId, kind: 'COMPANY_LOGO' },
        select: { data: true, mimeType: true },
      })
    : null;
  const legalName = settings?.legalName.trim() || '';

  return {
    name: settings?.tradeName.trim() || legalName || 'DSolar ERP',
    legalName,
    legalForm: settings?.legalForm.trim() || '',
    taxId: settings?.taxId.trim() || '',
    registrationNumber: settings?.registrationNumber.trim() || '',
    address: settings?.address.trim() || '',
    phone: settings?.phone.trim() || '',
    email: settings?.email.trim() || '',
    website: settings?.website.trim() || '',
    footer: settings?.documentFooter.trim() || '',
    timeZone: settings?.timeZone || DEFAULT_TIME_ZONE,
    logo,
  };
}
