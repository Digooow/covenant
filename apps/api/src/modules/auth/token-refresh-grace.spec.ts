import type { CryptoService } from '../../common/security/crypto.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { RedisService } from '../../infra/redis.service';
import type { AccountSessionIssuer } from './account-session-issuer.service';
import type { AccountRepository } from './account.repository';
import type { AuthTokenRepository } from './auth-token.repository';
import type { SessionService } from './session.service';
import { TokenRefreshService } from './token-refresh.service';

const ACCOUNT = { id: 'acc-1', username: 'Elena', role: 'PLAYER' };

function createService(graceAvailableAfterReads: number) {
  let reads = 0;
  const revokeFamily = jest.fn().mockResolvedValue(undefined);
  const service = new TokenRefreshService(
    {} as AccountRepository,
    {
      findByTokenHashWithAccount: jest.fn().mockResolvedValue({
        id: 'tok-1',
        accountId: ACCOUNT.id,
        familyId: 'fam-1',
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(),
        account: ACCOUNT,
      }),
      revokeFamily,
    } as unknown as AuthTokenRepository,
    {
      getString: jest.fn(() => {
        reads += 1;
        return Promise.resolve(reads > graceAvailableAfterReads ? 'enc' : null);
      }),
    } as unknown as RedisService,
    {
      sha256Hex: (value: string) => `sha:${value}`,
      decryptJson: () => ({
        accountId: ACCOUNT.id,
        familyId: 'fam-1',
        sessionSid: 'sid-new',
        refreshToken: 'refresh-new',
      }),
    } as unknown as CryptoService,
    {
      getSessionByRawSid: jest.fn().mockResolvedValue({
        accountId: ACCOUNT.id,
        familyId: 'fam-1',
        state: 'AUTHENTICATED',
        mfaMethods: [],
      }),
      buildAuthSessionResponse: jest.fn(() => ({ authenticated: true })),
      revokeAllForAccount: jest.fn(),
    } as unknown as SessionService,
    {} as AccountSessionIssuer,
    { emitEvent: jest.fn() } as unknown as StructuredLoggerService,
  );
  return { service, revokeFamily };
}

describe('TokenRefreshService (janela de grace entre abas)', () => {
  it('waits for a slow grace write instead of flagging the second tab as token reuse', async () => {
    const { service, revokeFamily } = createService(3);

    await expect(service.refresh('old-refresh')).resolves.toEqual(
      expect.objectContaining({
        sessionSid: 'sid-new',
        refreshToken: 'refresh-new',
      }),
    );
    expect(revokeFamily).not.toHaveBeenCalled();
  });

  it('still revokes the family when no grace shows up (real reuse)', async () => {
    const { service, revokeFamily } = createService(Number.POSITIVE_INFINITY);

    await expect(service.refresh('stolen-refresh')).rejects.toThrow(
      'Sessão revogada por segurança',
    );
    expect(revokeFamily).toHaveBeenCalledWith('fam-1');
  });
});
