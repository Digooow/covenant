import * as z from 'zod';

export const AccountRoleSchema = z.enum(['VISITOR', 'PLAYER', 'MODERATOR', 'ADMIN']);
export type AccountRole = z.infer<typeof AccountRoleSchema>;

export const PermissionScopeSchema = z.enum([
  'world:read',
  'account:read',
  'account:manage',
  'character:read',
  'character:write',
  'devkit:run',
  'ops:audit',
  'ops:admin',
]);
export type PermissionScope = z.infer<typeof PermissionScopeSchema>;

const PLAYER_BASE_SCOPES: readonly PermissionScope[] = [
  'world:read',
  'account:read',
  'account:manage',
  'character:read',
  'character:write',
  'devkit:run',
];

export const ROLE_DEFAULT_SCOPES: Readonly<Record<AccountRole, readonly PermissionScope[]>> = {
  VISITOR: ['world:read'],
  PLAYER: PLAYER_BASE_SCOPES,
  MODERATOR: [...PLAYER_BASE_SCOPES, 'ops:audit'],
  ADMIN: [...PLAYER_BASE_SCOPES, 'ops:audit', 'ops:admin'],
};

export function hasRequiredRole(
  currentRole: AccountRole,
  requiredRoles: readonly AccountRole[],
): boolean {
  if (requiredRoles.length === 0) {
    return true;
  }
  return requiredRoles.includes(currentRole);
}

export function hasRequiredScopes(
  currentScopes: readonly PermissionScope[],
  requiredScopes: readonly PermissionScope[],
): boolean {
  if (requiredScopes.length === 0) {
    return true;
  }
  return requiredScopes.every((scope) => currentScopes.includes(scope));
}
