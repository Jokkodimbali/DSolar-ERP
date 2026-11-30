import { SetMetadata } from '@nestjs/common';
import { INTERNAL_PERMISSIONS } from '../domain/internal-permissions';

export const PUBLIC_ROUTE = 'dsolar.public_route';
export const AUTHENTICATED_ONLY = 'dsolar.authenticated_only';

export const PublicRoute = () => SetMetadata(PUBLIC_ROUTE, true);
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY, true);

export { INTERNAL_PERMISSIONS };
