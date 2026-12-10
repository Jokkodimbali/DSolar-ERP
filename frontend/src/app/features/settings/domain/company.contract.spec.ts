import { describe, expect, it } from 'vitest';
import {
  blankCompany,
  blankCompanyBrand,
  companyInput,
  parseApplicationPreferences,
  parseCompany,
  parseCompanyBrand,
  parseLogo,
} from './company.contract';

describe('Paramètres entreprise', () => {
  const input = { ...blankCompany(), legalName: 'DSolar' };

  it('traite une entreprise non configurée et contrôle la révision', () => {
    expect(parseCompany(null).revision).toBe(0);
    expect(parseCompany({ ...input, revision: 1 }).input).toEqual(input);
    expect(() => parseCompany({ ...input, revision: -1 })).toThrow();
  });

  it('refuse les URL externes de logo, les seuils incorrects et les sites non sécurisés', () => {
    expect(() => companyInput({ ...input, logoUrl: 'https://example.org/logo.png' })).toThrow();
    expect(() => companyInput({ ...input, lowStockThreshold: -1 })).toThrow();
    expect(() => companyInput({ ...input, website: 'http://example.org' })).toThrow();
  });

  it('valide et normalise le taux de TVA modifiable de l’entreprise', () => {
    expect(companyInput({ ...input, defaultTaxRate: '0' }).defaultTaxRate).toBe('0.0000');
    expect(() => companyInput({ ...input, defaultTaxRate: '15.5' })).toThrow();
    expect(() => companyInput({ ...input, defaultTaxRate: '100.01' })).toThrow();
    expect(blankCompany().defaultTaxRate).toBe('18.0000');
  });

  it('conserve les numéros secondaires et rejette les doublons ou formats invalides', () => {
    expect(
      companyInput({ ...input, phone: '+221 33 800 00 00', additionalPhones: [' +221 77 000 00 00 '] })
        .additionalPhones,
    ).toEqual(['+221 77 000 00 00']);
    expect(() =>
      companyInput({ ...input, phone: '+221 33 800 00 00', additionalPhones: ['+221 33 800 00 00'] }),
    ).toThrow();
    expect(() => companyInput({ ...input, additionalPhones: ['invalid@phone'] })).toThrow();
  });

  it('vérifie le MIME et la référence du logo', () => {
    const id = 'c31ac59c-8148-4664-8745-496a9618f202';
    const url = '/api/v1/media/images/' + id;
    expect(parseLogo({ id, url, mimeType: 'image/png' })).toBe(url);
    expect(() => parseLogo({ id, url, mimeType: 'image/svg+xml' })).toThrow();
  });

  it('ne fabrique pas une identité d’entreprise quand la configuration est absente', () => {
    expect(parseCompanyBrand(null)).toEqual(blankCompanyBrand());
    expect(blankCompanyBrand().legalName).toBe('');
    expect(blankCompanyBrand().taxId).toBe('');
  });

  it('valide et expose les préférences globales utilisées par tous les modules', () => {
    expect(
      parseApplicationPreferences({
        timeZone: 'Europe/Paris',
        lowStockThreshold: 12,
        notificationsEnabled: false,
      }),
    ).toEqual({ timeZone: 'Europe/Paris', lowStockThreshold: 12, notificationsEnabled: false });
    expect(() =>
      parseApplicationPreferences({
        timeZone: 'Europe/Paris',
        lowStockThreshold: 12,
        notificationsEnabled: 'false',
      }),
    ).toThrow();
  });
});
