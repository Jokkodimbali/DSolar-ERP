import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { COMPANY_SETTINGS, CompanySettingsInput, CompanySettingsPort } from './company-settings.port';

@Injectable()
export class CompanySettingsService {
  constructor(@Inject(COMPANY_SETTINGS) private readonly repository: CompanySettingsPort) {}

  current(actorId: string) {
    return this.repository.current(actorId);
  }

  applicationPreferences() {
    return this.repository.applicationPreferences();
  }

  documentBrand() {
    return this.repository.documentBrand();
  }

  save(actorId: string, expectedRevision: number, input: CompanySettingsInput) {
    const normalized = {
      ...input,
      legalName: input.legalName.trim(),
      tradeName: input.tradeName.trim(),
      taxId: input.taxId.trim(),
      registrationNumber: input.registrationNumber.trim(),
      legalForm: input.legalForm.trim(),
      shareCapital: (input.shareCapital ?? '').replace(/\s/g, ''),
      address: input.address.trim(),
      phone: input.phone.trim(),
      additionalPhones: (input.additionalPhones ?? []).map((phone) => phone.trim()),
      email: input.email.trim(),
      website: input.website.trim(),
      logoUrl: input.logoUrl.trim(),
      stampUrl: input.stampUrl.trim(),
      signatureUrl: input.signatureUrl.trim(),
      bankName: input.bankName.trim(),
      bankAccount: input.bankAccount.trim(),
      documentFooter: input.documentFooter.trim(),
      timeZone: input.timeZone?.trim() || 'Africa/Dakar',
      defaultTaxRate: input.defaultTaxRate.trim().replace(',', '.'),
    };
    if (![0, 18].includes(Number(normalized.defaultTaxRate)))
      throw new BadRequestException('Le taux de TVA par défaut doit être de 0 % ou 18 %.');
    if (!/^\d{0,15}$/.test(normalized.shareCapital))
      throw new BadRequestException('Le capital social doit être un nombre entier en FCFA.');
    if (!normalized.legalName) throw new BadRequestException('Raison sociale obligatoire.');
    const phoneNumbers = [normalized.phone, ...normalized.additionalPhones].filter(Boolean);
    const phoneDigits = phoneNumbers.map((phone) => phone.replace(/\D/g, ''));
    if (
      normalized.additionalPhones.length > 5 ||
      normalized.additionalPhones.some(
        (phone) => !/^[+()\d\s.-]{7,30}$/.test(phone) || phone.replace(/\D/g, '').length < 7,
      ) ||
      new Set(phoneDigits).size !== phoneDigits.length
    )
      throw new BadRequestException('Saisissez au plus cinq numéros supplémentaires valides et distincts.');
    if (normalized.email && !isEmail(normalized.email))
      throw new BadRequestException('L’adresse électronique de l’entreprise est invalide.');
    try {
      new Intl.DateTimeFormat('fr-SN', { timeZone: normalized.timeZone });
    } catch {
      throw new BadRequestException(
        'Fuseau horaire invalide. Utilisez un identifiant IANA, par exemple Africa/Dakar.',
      );
    }
    for (const [label, path] of [
      ['Le logo', normalized.logoUrl],
      ['Le cachet', normalized.stampUrl],
      ['La signature', normalized.signatureUrl],
    ]) {
      if (
        path &&
        !/^\/api\/v1\/media\/images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          path,
        )
      )
        throw new BadRequestException(
          `${label} doit être téléversé depuis le formulaire des paramètres de l’entreprise.`,
        );
    }
    for (const value of [normalized.website]) {
      if (!value) continue;
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      } catch {
        throw new BadRequestException('Les liens doivent être des URL HTTPS sans identifiants.');
      }
    }
    return this.repository.save(actorId, expectedRevision, normalized);
  }
}
