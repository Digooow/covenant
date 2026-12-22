import type { WorldSocketIdentity } from './world-socket-session.resolver';
import {
  type WorldSyncHandshakeSocket,
  createWorldSyncHandshakeMiddleware,
  logWorldSyncHandshakeFailure,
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
