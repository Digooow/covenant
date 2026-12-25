import type { WorldSocketIdentity } from './world-socket-session.resolver';
import {
  type WorldSyncHandshakeSocket,
  createWorldSyncHandshakeMiddleware,
  logWorldSyncHandshakeFailure,
  resolveWorldActionActor,
  runGuardedSocketAction,
} from './world-sync-handshake.util';

const IDENTITY: WorldSocketIdentity = {
  accountId: 'acc-1',
  username: 'viajante',
  role: 'PLAYER',
  familyId: 'family-1',
};

function runMiddleware(
  authenticate: () => Promise<WorldSocketIdentity | null>,
  onInfraError = jest.fn(),
) {
  const socket: WorldSyncHandshakeSocket = { data: {} };
  const middleware = createWorldSyncHandshakeMiddleware({
    authenticate,
    onInfraError,
  });
  const result = new Promise<Error | undefined>((resolve) => {
    middleware(socket, (err) => resolve(err));
  });
  return { socket, result, onInfraError };
}

describe('createWorldSyncHandshakeMiddleware', () => {
  it('stores the identity and accepts an authenticated socket', async () => {
    const { socket, result } = runMiddleware(() => Promise.resolve(IDENTITY));
    expect(await result).toBeUndefined();
    expect(socket.data.account).toEqual(IDENTITY);
  });

  it('answers UNAUTHENTICATED when there is no valid session', async () => {
    const { socket, result, onInfraError } = runMiddleware(() =>
      Promise.resolve(null),
    );
    expect((await result)?.message).toBe('UNAUTHENTICATED');
    expect(socket.data.account).toBeUndefined();
    expect(onInfraError).not.toHaveBeenCalled();
  });

  it('answers SYNC_UNAVAILABLE and reports the error when the lookup throws', async () => {
    const failure = new Error('redis caiu');
    const { result, onInfraError } = runMiddleware(() =>
      Promise.reject(failure),
    );
    expect((await result)?.message).toBe('SYNC_UNAVAILABLE');
    expect(onInfraError).toHaveBeenCalledWith(failure);
  });
});

describe('logWorldSyncHandshakeFailure', () => {
  it('emits a warn event with the error message and a stable code', () => {
    const logger = { emitEvent: jest.fn() };
    logWorldSyncHandshakeFailure(logger, new Error('postgres fora'));
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('postgres fora'),
      expect.objectContaining({
        context: 'WorldSyncGateway',
        errorCode: 'WORLD_SYNC_HANDSHAKE_UNAVAILABLE',
      }),
    );
  });
});

describe('resolveWorldActionActor', () => {
  it('returns unauthenticated when socket has no identity', () => {
    const onUnauthenticated = jest.fn();
    const onRateLimited = jest.fn();
    const limiter = { tryConsume: jest.fn(() => true) };
    const actor = resolveWorldActionActor({
      client: { id: 'sock-1', data: {} },
      limiter,
      onUnauthenticated,
      onRateLimited,
      nowMs: 1000,
    });
    expect(actor).toBeNull();
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
    expect(limiter.tryConsume).not.toHaveBeenCalled();
    expect(onRateLimited).not.toHaveBeenCalled();
  });

  it('returns rate_limited when limiter denies the request', () => {
    const onUnauthenticated = jest.fn();
    const onRateLimited = jest.fn();
    const limiter = { tryConsume: jest.fn(() => false) };
    const actor = resolveWorldActionActor({
      client: { id: 'sock-1', data: { account: IDENTITY } },
      limiter,
      onUnauthenticated,
      onRateLimited,
      nowMs: 2500,
    });
    expect(actor).toBeNull();
    expect(limiter.tryConsume).toHaveBeenCalledWith('sock-1', 2500);
    expect(onRateLimited).toHaveBeenCalledTimes(1);
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it('returns connectionId and accountId when authenticated and within limit', () => {
    const actor = resolveWorldActionActor({
      client: { id: 'sock-9', data: { account: IDENTITY } },
      limiter: { tryConsume: () => true },
      onUnauthenticated: jest.fn(),
      onRateLimited: jest.fn(),
      nowMs: 3000,
    });
    expect(actor).toEqual({ connectionId: 'sock-9', accountId: 'acc-1' });
  });
});

describe('runGuardedSocketAction', () => {
  it('runs the action without logging when it resolves', async () => {
    const logger = { emitEvent: jest.fn() };
    const onFailure = jest.fn();
    const action = jest.fn(() => Promise.resolve());
    await runGuardedSocketAction({
      logger,
      context: 'TestGateway',
      errorCode: 'TEST_FAILED',
      label: 'Test',
      event: 'test:ping',
      action,
      onFailure,
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(logger.emitEvent).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('logs structured error and invokes onFailure when the action rejects', async () => {
    const logger = { emitEvent: jest.fn() };
    const onFailure = jest.fn();
    await runGuardedSocketAction({
      logger,
      context: 'TestGateway',
      errorCode: 'TEST_FAILED',
      label: 'Test',
      event: 'test:boom',
      action: () => Promise.reject(new Error('redis timeout')),
      onFailure,
    });
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      'Test handler "test:boom" failed: redis timeout',
      { context: 'TestGateway', errorCode: 'TEST_FAILED' },
    );
    expect(onFailure).toHaveBeenCalledTimes(1);
  });
});
