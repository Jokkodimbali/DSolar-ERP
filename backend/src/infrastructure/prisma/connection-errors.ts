const CONNECTION_ERRORS = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

export function prismaConnectionErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  for (const key of ['code', 'errorCode'] as const) {
    const value = key in error ? (error as Record<string, unknown>)[key] : undefined;
    if (typeof value === 'string' && CONNECTION_ERRORS.has(value)) return value;
  }
  return undefined;
}

export function runtimeDatabaseUrl(value: string | undefined): string | undefined {
  if (!value) return value;
  const url = new URL(value);
  if (url.hostname.endsWith('.neon.tech')) {
    const defaults: Record<string, string> = {
      connect_timeout: '15',
      connection_limit: '8',
    };
    for (const [key, setting] of Object.entries(defaults)) {
      if (!url.searchParams.has(key)) url.searchParams.set(key, setting);
    }
  }
  return url.toString();
}
