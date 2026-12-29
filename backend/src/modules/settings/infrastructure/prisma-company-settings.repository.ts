import { retryWriteConflict } from '../../../infrastructure/prisma/retry-write-conflict';
import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { CompanySettingsInput, CompanySettingsPort } from '../application/company-settings.port';

@Injectable()
export class PrismaCompanySettingsRepository implements CompanySettingsPort {
  constructor(private readonly prisma: PrismaService) {}

  documentBrand() {
    return this.prisma.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: {
        legalName: true,
        tradeName: true,
        legalForm: true,
        shareCapital: true,
        taxId: true,
        registrationNumber: true,
        address: true,
        phone: true,
        additionalPhones: true,
        email: true,
        website: true,
        logoUrl: true,
        stampUrl: true,
        signatureUrl: true,
        bankName: true,
        bankAccount: true,
        documentFooter: true,
        timeZone: true,
      },
    });
  }

  async applicationPreferences() {
    const settings = await this.prisma.companySettings.findFirst({
      orderBy: { revision: 'desc' },
      select: { timeZone: true, lowStockThreshold: true, notificationsEnabled: true },
    });
    return {
      timeZone: settings?.timeZone || 'Africa/Dakar',
      lowStockThreshold: settings?.lowStockThreshold ?? 5,
      notificationsEnabled: settings?.notificationsEnabled ?? true,
    };
  }

  private async authorize(tx: Prisma.TransactionClient, actorId: string): Promise<void> {
    const admin = await tx.user.findFirst({
      where: { id: actorId, status: 'ACTIVE', roles: { some: { role: { code: 'ADMIN' } } } },
      select: { id: true },
    });
    if (!admin) throw new ForbiddenException('Paramètres réservés à l’administrateur.');
  }

  current(actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.authorize(tx, actorId);
        const settings = await tx.companySettings.findFirst({ orderBy: { revision: 'desc' } });
        return settings ? { ...settings, defaultTaxRate: settings.defaultTaxRate.toFixed(4) } : null;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async save(actorId: string, expectedRevision: number, input: CompanySettingsInput) {
    try {
      return await retryWriteConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            await this.authorize(tx, actorId);
            const current = await tx.companySettings.findFirst({
              orderBy: { revision: 'desc' },
              select: { revision: true },
            });
            if ((current?.revision ?? 0) !== expectedRevision)
              throw new ConflictException('Les paramètres ont changé. Rechargez la dernière version.');
            if (input.logoUrl) {
              const id = input.logoUrl.split('/').pop();
              if (
                !id ||
                !(await tx.imageAsset.findFirst({
                  where: { id, kind: 'COMPANY_LOGO' },
                  select: { id: true },
                }))
              )
                throw new ConflictException('Le logo téléversé est introuvable.');
            }
            for (const [url, kind, label] of [
              [input.stampUrl, 'COMPANY_STAMP', 'Le cachet'],
              [input.signatureUrl, 'COMPANY_SIGNATURE', 'La signature'],
            ] as const) {
              if (!url) continue;
              const id = url.split('/').pop();
              if (!id || !(await tx.imageAsset.findFirst({ where: { id, kind }, select: { id: true } })))
                throw new ConflictException(`${label} téléversé est introuvable.`);
            }
            const created = await tx.companySettings.create({
              data: { ...input, revision: expectedRevision + 1 },
            });
            await tx.auditLog.create({
              data: {
                actorId,
                action: 'COMPANY_SETTINGS_UPDATED',
                entityType: 'CompanySettings',
                entityId: created.id,
                payload: { revision: created.revision },
              },
            });
            return { ...created, defaultTaxRate: created.defaultTaxRate.toFixed(4) };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code))
        throw new ConflictException(
          'Modification concurrente des paramètres. Rechargez la dernière version.',
        );
      throw error;
    }
  }
}
