import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Accès réservé au serveur du site public. Fermé tant que SITE_API_KEY n’est pas définie. */
@Injectable()
export class SiteKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.SITE_API_KEY ?? '';
    const given = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>().headers[
      'x-site-key'
    ];
    if (
      expected.length >= 32 &&
      typeof given === 'string' &&
      timingSafeEqual(digest(given), digest(expected))
    )
      return true;
    throw new UnauthorizedException('Clé du site invalide.');
  }
}
