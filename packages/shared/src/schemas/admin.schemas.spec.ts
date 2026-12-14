import { describe, expect, it } from 'vitest';
import {
  ADMIN_MAX_PAGE_LIMIT,
  AdminDatabaseQuerySchema,
  AdminRedisPurgeInputSchema,
  AdminRedisQuerySchema,
  AdminUsersQuerySchema,
  maskEmailForAdmin,
} from './admin.schemas';
import { ROLE_DEFAULT_SCOPES } from './rbac.schemas';

describe('admin and ops:admin shared schemas', () => {
  it('grants ops:admin strictly to ADMIN role', () => {
    expect(ROLE_DEFAULT_SCOPES.ADMIN).toContain('ops:admin');
    expect(ROLE_DEFAULT_SCOPES.MODERATOR).not.toContain('ops:admin');
    expect(ROLE_DEFAULT_SCOPES.PLAYER).not.toContain('ops:admin');
    expect(ROLE_DEFAULT_SCOPES.VISITOR).not.toContain('ops:admin');
  });

  it('enforces pagination ceilings and strict query/purge inputs', () => {
    expect(AdminUsersQuerySchema.parse({}).limit).toBe(20);
    expect(AdminUsersQuerySchema.safeParse({ limit: ADMIN_MAX_PAGE_LIMIT + 1 }).success).toBe(
      false,
    );
    expect(AdminDatabaseQuerySchema.safeParse({ extraField: 'sql' }).success).toBe(false);
    expect(AdminDatabaseQuerySchema.safeParse({ offset: 99_999 }).success).toBe(false);
    expect(AdminRedisQuerySchema.safeParse({ prefix: 'sess:' }).success).toBe(true);
    expect(AdminRedisQuerySchema.safeParse({ prefix: '*' }).success).toBe(false);
    expect(AdminRedisPurgeInputSchema.safeParse({ confirm: true, prefix: 'sess:' }).success).toBe(
      false,
    );
    expect(
      AdminRedisPurgeInputSchema.safeParse({ confirm: true, prefix: 'world:presence:' }).success,
    ).toBe(true);
  });

  it('masks emails without exposing raw local-part', () => {
    expect(maskEmailForAdmin('rodrigo@covenant.dev')).toBe('ro***@covenant.dev');
    expect(maskEmailForAdmin('a@b.dev')).toBe('a***@b.dev');
    expect(maskEmailForAdmin('invalid')).toBe('***');
  });
});
