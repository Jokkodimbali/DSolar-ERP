import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import { prismaConnectionErrorCode } from '../prisma/connection-errors';

@Catch()
export class SafeExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(SafeExceptionFilter.name);
  constructor(private readonly adapter: HttpAdapterHost) {
    super(adapter.httpAdapter);
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    if (exception instanceof HttpException && exception.getStatus() < 500) {
      const status = exception.getStatus();
      const body: unknown = exception.getResponse();
      const raw =
        typeof body === 'string'
          ? body
          : body && typeof body === 'object' && 'message' in body
            ? body.message
            : undefined;
      const defaults: Record<number, string> = {
        400: 'Requête invalide. Vérifiez les données transmises.',
        401: 'Authentification requise ou session expirée.',
        403: 'Accès non autorisé.',
        404: 'Ressource introuvable.',
        405: 'Méthode HTTP non autorisée.',
        409: 'Conflit de données.',
        413: 'Le fichier ou la requête dépasse la taille autorisée.',
        415: 'Format de fichier ou type de contenu non pris en charge.',
        422: 'Données impossibles à traiter.',
        429: 'Trop de requêtes. Réessayez ultérieurement.',
      };
      const translate = (message: string): string => {
        if (/^Unexpected field$/i.test(message))
          return 'Champ de téléversement invalide : utilisez le champ « file ».';
        if (/^File too large$/i.test(message)) return 'Le fichier dépasse la taille maximale autorisée.';
        if (/^Validation failed \(boolean string is expected\)/i.test(message))
          return 'Une réponse par oui ou par non est attendue.';
        if (/^Validation failed \(uuid is expected\)/i.test(message)) return 'Identifiant invalide.';
        if (/^Validation failed \(numeric string is expected\)/i.test(message))
          return 'Un nombre valide est attendu.';
        if (
          /^(Cannot (GET|POST|PUT|PATCH|DELETE)|Not Found|Bad Request|Unauthorized|Forbidden|Conflict|Payload Too Large|Unsupported Media Type|Unexpected field|File too large|Unexpected end of form|Multipart:|Unexpected token)/i.test(
            message,
          )
        )
          return defaults[status] ?? 'Requête refusée.';
        return message;
      };
      const message = Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === 'string').map(translate)
        : typeof raw === 'string'
          ? translate(raw)
          : (defaults[status] ?? 'Requête refusée.');
      if (this.adapter.httpAdapter.isHeadersSent(response)) this.adapter.httpAdapter.end(response);
      else this.adapter.httpAdapter.reply(response, { statusCode: status, message }, status);
      return;
    }
    // Sous isolation sérialisable, un `SELECT … FOR UPDATE` perdant remonte en P2010 (40001/40P01).
    const conflict =
      exception instanceof Prisma.PrismaClientKnownRequestError &&
      (['P2002', 'P2003', 'P2034'].includes(exception.code) ||
        (exception.code === 'P2010' && ['40001', '40P01'].includes(String(exception.meta?.code))));
    const tooLarge =
      typeof exception === 'object' &&
      exception !== null &&
      'type' in exception &&
      exception.type === 'entity.too.large';
    if (tooLarge) {
      const status = HttpStatus.PAYLOAD_TOO_LARGE;
      const message = 'Le fichier ou la requête dépasse la taille autorisée.';
      this.adapter.httpAdapter.reply(response, { statusCode: status, message }, status);
      return;
    }
    const connectionError = prismaConnectionErrorCode(exception);
    const status = connectionError
      ? HttpStatus.SERVICE_UNAVAILABLE
      : conflict
        ? HttpStatus.CONFLICT
        : exception instanceof HttpException
          ? exception.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
    if (!conflict) {
      const code =
        connectionError ??
        (exception instanceof Prisma.PrismaClientKnownRequestError ? exception.code : undefined);
      const routeDetails: unknown = request.route;
      const routePath =
        routeDetails &&
        typeof routeDetails === 'object' &&
        'path' in routeDetails &&
        typeof routeDetails.path === 'string'
          ? routeDetails.path
          : undefined;
      const route = routePath ? `${request.baseUrl}${routePath}` : request.path.split('?')[0];
      const transactionDetail =
        exception instanceof Prisma.PrismaClientKnownRequestError &&
        exception.code === 'P2028' &&
        typeof exception.meta?.error === 'string'
          ? ` — ${exception.meta.error.replace(/\s+/g, ' ').slice(0, 500)}`
          : '';
      this.logger.error(
        `Erreur technique HTTP : ${status} ${request.method} ${route}` +
          (code ? ` (Prisma ${code})` : '') +
          transactionDetail,
      );
    }
    if (this.adapter.httpAdapter.isHeadersSent(response)) {
      this.adapter.httpAdapter.end(response);
      return;
    }
    if (connectionError) response.setHeader('Retry-After', '10');
    this.adapter.httpAdapter.reply(
      response,
      {
        statusCode: status,
        message: connectionError
          ? 'La base de données est temporairement indisponible. Réessayez dans quelques instants.'
          : conflict
            ? 'Conflit de données ou opération concurrente.'
            : 'Une erreur technique est survenue. Réessayez dans quelques instants.',
      },
      status,
    );
  }
}
