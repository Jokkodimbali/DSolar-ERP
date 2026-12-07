import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { assertRuntimePrivileges } from './runtime-privileges';
import { prismaConnectionErrorCode, runtimeDatabaseUrl } from './connection-errors';

const MAX_CONNECT_ATTEMPTS = 5;
const INITIAL_CONNECT_RETRY_DELAY_MS = 500;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const url = runtimeDatabaseUrl(process.env.DATABASE_URL);
    super(url ? { datasources: { db: { url } } } : undefined);
  }

  async onModuleInit(): Promise<void> {
    await this.connectWithRetry();
    try {
      if (process.env.DB_REQUIRE_RESTRICTED_ROLE === 'true') await assertRuntimePrivileges(this);
    } catch (error) {
      await this.$disconnect();
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  private async connectWithRetry(): Promise<void> {
    for (let attempt = 1; attempt <= MAX_CONNECT_ATTEMPTS; attempt += 1) {
      try {
        await this.$connect();
        return;
      } catch (error) {
        const errorCode = prismaConnectionErrorCode(error);
        const shouldRetry = Boolean(errorCode);

        if (!shouldRetry || attempt === MAX_CONNECT_ATTEMPTS) throw error;

        const delayMs = INITIAL_CONNECT_RETRY_DELAY_MS * 2 ** (attempt - 1);
        this.logger.warn(
          `Connexion PostgreSQL indisponible (${errorCode}). Nouvelle tentative ${attempt + 1}/${MAX_CONNECT_ATTEMPTS} dans ${delayMs} ms.`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}
