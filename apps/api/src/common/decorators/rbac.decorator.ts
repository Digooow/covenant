import { SetMetadata } from '@nestjs/common';
import type { AccountRole, PermissionScope } from '@covenant/shared';

export const ROLES_KEY = 'covenant:roles';
export const SCOPES_KEY = 'covenant:scopes';

export const Roles = (...roles: AccountRole[]) => SetMetadata(ROLES_KEY, roles);

export const Scopes = (...scopes: PermissionScope[]) =>
  SetMetadata(SCOPES_KEY, scopes);
