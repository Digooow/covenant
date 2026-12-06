import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../../config/env.schema';
import { AdminMfaGuard } from './admin-mfa.guard';
import type { AdminRepository } from './admin.repository';

function buildContext(account?: {
  readonly accountId: string;
  readonly role: string;
}): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ account, path: '/api/v1/admin/overview' }),
    }),
  } as unknown as ExecutionContext;
}

describe('AdminMfaGuard', () => {
  const createConfig = (env: 'test' | 'production' | 'development') =>
    ({
      get: () => env,
    }) as unknown as ConfigService<ApiEnvConfig, true>;

  it('denies non-ADMIN roles and ADMIN without MFA in production/test', async () => {
    const repo = {
      findAdminSecurityStatus: jest.fn().mockResolvedValue({
        role: 'ADMIN',
        mfaEnabled: false,
      }),
    } as unknown as AdminRepository;

    const guard = new AdminMfaGuard(repo, createConfig('production'));
    await expect(
      guard.canActivate(buildContext({ accountId: 'acc-1', role: 'PLAYER' })),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(buildContext({ accountId: 'acc-1', role: 'ADMIN' })),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows ADMIN with MFA enabled in production and allows ADMIN in development', async () => {
    const repo = {
      findAdminSecurityStatus: jest
        .fn()
        .mockResolvedValueOnce({ role: 'ADMIN', mfaEnabled: true })
        .mockResolvedValueOnce({ role: 'ADMIN', mfaEnabled: false }),
    } as unknown as AdminRepository;

    const prodGuard = new AdminMfaGuard(repo, createConfig('production'));
    expect(
      await prodGuard.canActivate(
        buildContext({ accountId: 'acc-1', role: 'ADMIN' }),
      ),
    ).toBe(true);

    const devGuard = new AdminMfaGuard(repo, createConfig('development'));
    expect(
      await devGuard.canActivate(
        buildContext({ accountId: 'acc-1', role: 'ADMIN' }),
      ),
    ).toBe(true);
  });
});
