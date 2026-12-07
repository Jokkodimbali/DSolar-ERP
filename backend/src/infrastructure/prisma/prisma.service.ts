import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { assertRuntimePrivileges } from './runtime-privileges';

const MAX_CONNECT_ATTEMPTS = 5;
const INITIAL_CONNECT_RETRY_DELAY_MS = 500;
const RETRYABLE_CONNECTION_ERRORS = new Set(['P1001', 'P1002', 'P1008', 'P1017']);

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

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
        const errorCode = this.getPrismaErrorCode(error);
        const shouldRetry = errorCode && RETRYABLE_CONNECTION_ERRORS.has(errorCode);

        if (!shouldRetry || attempt === MAX_CONNECT_ATTEMPTS) throw error;

        const delayMs = INITIAL_CONNECT_RETRY_DELAY_MS * 2 ** (attempt - 1);
        this.logger.warn(
          `Connexion PostgreSQL indisponible (${errorCode}). Nouvelle tentative ${attempt + 1}/${MAX_CONNECT_ATTEMPTS} dans ${delayMs} ms.`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  private getPrismaErrorCode(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null || !('errorCode' in error)) return undefined;
    const code = (error as { errorCode?: unknown }).errorCode;
    return typeof code === 'string' ? code : undefined;
  }
}
