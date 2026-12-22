import type { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import type {
  AtomicSessionPromotionInput,
  SessionRepository,
} from './auth-storage.ports';
import {
  type SessionRevocation,
  SessionRevocationNotifier,
} from './session-revocation.notifier';
import { SessionService } from './session.service';

const ACCOUNT_ID = '33333333-3333-4333-8333-333333333333';

function buildSessions() {
  const values: Record<string, string> = {};
  const indexes: Record<string, string[]> = {};
  const redis: SessionRepository = {
    getJson: <T>(key: string) =>
      Promise.resolve(
        values[key] === undefined ? null : (JSON.parse(values[key]) as T),
      ),
    setJsonEx: (key, _ttl, value) => {
      values[key] = JSON.stringify(value);
      return Promise.resolve();
    },
    delKeys: (...keys) => {
      keys.forEach((key) => delete values[key]);
      return Promise.resolve(keys.length);
    },
    addToSetWithTtl: (key, member) => {
      indexes[key] = [...(indexes[key] ?? []), member];
      return Promise.resolve();
    },
    getSetMembers: (key) => Promise.resolve([...(indexes[key] ?? [])]),
    removeSetMembers: (key, ...members) => {
      indexes[key] = (indexes[key] ?? []).filter((m) => !members.includes(m));
      return Promise.resolve();
    },
    promoteSession: (input: AtomicSessionPromotionInput) => {
      const raw = values[input.oldKey];
      if (!raw) return Promise.resolve(false);
      const current = JSON.parse(raw) as { accountId?: string; state?: string };
      if (
        current.accountId !== input.expectedAccountId ||
        current.state !== input.expectedState
      ) {
        return Promise.resolve(false);
      }
      values[input.newKey] = JSON.stringify(input.promotedValue);
      indexes[input.indexKey] = [
        ...(indexes[input.indexKey] ?? []).filter(
          (m) => m !== input.oldSidHash,
        ),
        input.newSidHash,
      ];
      delete values[input.oldKey];
      return Promise.resolve(true);
    },
  };
  const config = {
    get: (key: keyof ApiEnvConfig) =>
      ({ APP_ENCRYPTION_KEY: 'e'.repeat(64), SESSION_TTL_SEC: 900 })[
        key as string
      ],
  } as unknown as ConfigService<ApiEnvConfig, true>;
  const notifier = new SessionRevocationNotifier();
  const published: SessionRevocation[] = [];
  notifier.subscribe((revocation) => published.push(revocation));
  const service = new SessionService(
    redis,
    new CryptoService(config),
    config,
    notifier,
  );
  const open = (familyId: string) =>
    service.createSession({
      accountId: ACCOUNT_ID,
      username: 'viajante',
      familyId,
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
  return { service, published, open, notifier, values, indexes };
}

describe('SessionService revocation events (world sockets)', () => {
  it('announces the family and deletes family_auth on logout, when no session of it is left', async () => {
    const { service, published, open, values } = buildSessions();
    const { rawSid } = await open('family-a');

    await service.revokeByRawSid(rawSid);

    expect(values['family_auth:family-a']).toBeUndefined();
    expect(published).toEqual([
      { kind: 'family', accountId: ACCOUNT_ID, familyId: 'family-a' },
    ]);
  });

  it('stays quiet and keeps family_auth on refresh rotation, because the new session of the family already exists', async () => {
    const { service, published, open, values } = buildSessions();
    const previous = await open('family-a');
    await open('family-a');

    await service.revokeByRawSid(previous.rawSid);

    expect(values['family_auth:family-a']).toBeDefined();
    expect(published).toEqual([]);
  });

  it('announces nothing for an unknown or already expired sid', async () => {
    const { service, published } = buildSessions();
    await service.revokeByRawSid('x'.repeat(43));
    await service.revokeByRawSid(undefined);
    expect(published).toEqual([]);
  });

  it('announces the whole account and deletes family_auth on password reset, refresh reuse and LGPD deletion', async () => {
    const { service, published, open, values } = buildSessions();
    await open('family-a');
    await open('family-b');

    await service.revokeAllForAccount(ACCOUNT_ID);

    expect(values['family_auth:family-a']).toBeUndefined();
    expect(values['family_auth:family-b']).toBeUndefined();
    expect(published).toEqual([{ kind: 'account', accountId: ACCOUNT_ID }]);
  });

  it('announces the other families and deletes only their family_auth when the user ends the other devices', async () => {
    const { service, published, open, values } = buildSessions();
    await open('family-a');
    await open('family-b');

    await expect(
      service.revokeOtherSessionsForAccount(ACCOUNT_ID, 'family-a'),
    ).resolves.toBe(1);

    expect(values['family_auth:family-a']).toBeDefined();
    expect(values['family_auth:family-b']).toBeUndefined();
    expect(published).toEqual([
      {
        kind: 'other-families',
        accountId: ACCOUNT_ID,
        keepFamilyId: 'family-a',
      },
    ]);
  });

  it('removes the revoked sid from the account index on logout', async () => {
    const { service, open, indexes } = buildSessions();
    const kept = await open('family-a');
    const revoked = await open('family-b');

    await service.revokeByRawSid(revoked.rawSid);

    expect(indexes[`account_sessions:${ACCOUNT_ID}`]).toEqual([
      kept.session.sidHash,
    ]);
  });

  it('prunes index members whose session key already expired', async () => {
    const { service, open, values, indexes } = buildSessions();
    const expiredA = await open('family-a');
    const expiredB = await open('family-a');
    const alive = await open('family-b');
    delete values[`sess:${expiredA.session.sidHash}`];
    delete values[`sess:${expiredB.session.sidHash}`];

    await service.revokeOtherSessionsForAccount(ACCOUNT_ID, 'family-b');

    expect(indexes[`account_sessions:${ACCOUNT_ID}`]).toEqual([
      alive.session.sidHash,
    ]);
  });

  it('stops delivering after unsubscribe', () => {
    const { notifier, published } = buildSessions();
    const late: SessionRevocation[] = [];
    const unsubscribe = notifier.subscribe((revocation) =>
      late.push(revocation),
    );
    unsubscribe();
    notifier.publish({ kind: 'account', accountId: ACCOUNT_ID });
    expect(late).toEqual([]);
    expect(published).toHaveLength(1);
  });
});
