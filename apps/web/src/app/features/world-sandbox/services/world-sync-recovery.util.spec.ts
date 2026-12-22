import {
  WORLD_SYNC_RECONNECT_DELAYS_MS,
  WorldSyncRecoveryController,
  type WorldSyncRecoveryHooks,
  classifyConnectError,
  classifySyncError,
} from './world-sync-recovery.util';

function createHooks(refreshResult: Promise<boolean> = Promise.resolve(true)) {
  const hooks = {
    refreshSession: vi.fn<() => Promise<boolean>>(() => refreshResult),
    reconnect: vi.fn<() => void>(),
    giveUp: vi.fn<WorldSyncRecoveryHooks['giveUp']>(),
    setStatus: vi.fn<WorldSyncRecoveryHooks['setStatus']>(),
  };
  return { hooks, controller: new WorldSyncRecoveryController(hooks) };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('world-sync rejection classification', () => {
  it('maps handshake errors and keeps transport errors for socket.io to retry', () => {
    expect(classifyConnectError(new Error('UNAUTHENTICATED'))).toBe('unauthenticated');
    expect(classifyConnectError(new Error('SYNC_UNAVAILABLE'))).toBe('unavailable');
    expect(classifyConnectError(new Error('xhr poll error'))).toBeNull();
    expect(classifyConnectError(undefined)).toBeNull();
  });

  it('only treats world:sync-error UNAUTHENTICATED as a session problem', () => {
    expect(classifySyncError({ code: 'UNAUTHENTICATED' })).toBe('unauthenticated');
    expect(classifySyncError({ code: 'CONNECTION_LIMIT' })).toBe('unavailable');
    expect(classifySyncError({ code: 'SYNC_UNAVAILABLE' })).toBe('unavailable');
    expect(classifySyncError(undefined)).toBe('unavailable');
  });
});

describe('WorldSyncRecoveryController', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('refreshes the session once and reconnects after the first backoff step', async () => {
    const { hooks, controller } = createHooks();
    controller.handleRejection('unauthenticated');
    expect(hooks.setStatus).toHaveBeenCalledWith('unauthenticated');
    expect(hooks.refreshSession).toHaveBeenCalledTimes(1);
    await flushPromises();

    vi.advanceTimersByTime((WORLD_SYNC_RECONNECT_DELAYS_MS[0] ?? 0) - 1);
    expect(hooks.reconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(hooks.setStatus).toHaveBeenLastCalledWith('connecting');
    expect(hooks.reconnect).toHaveBeenCalledTimes(1);

    controller.handleRejection('unauthenticated');
    expect(hooks.refreshSession).toHaveBeenCalledTimes(1);
    expect(hooks.giveUp).toHaveBeenCalledWith('unauthenticated');
  });

  it('gives up without reconnecting when the refresh fails or throws', async () => {
    const refused = createHooks(Promise.resolve(false));
    refused.controller.handleRejection('unauthenticated');
    await flushPromises();
    expect(refused.hooks.giveUp).toHaveBeenCalledWith('unauthenticated');

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = createHooks(Promise.reject(new TypeError('rede')));
    broken.controller.handleRejection('unauthenticated');
    await flushPromises();
    expect(broken.hooks.giveUp).toHaveBeenCalledWith('unauthenticated');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('TypeError'));
    vi.runAllTimers();
    expect(refused.hooks.reconnect).not.toHaveBeenCalled();
    expect(broken.hooks.reconnect).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('retries transient failures with exponential backoff, never refreshing, then gives up offline', () => {
    const { hooks, controller } = createHooks();
    for (const delayMs of WORLD_SYNC_RECONNECT_DELAYS_MS) {
      controller.handleRejection('unavailable');
      expect(hooks.setStatus).toHaveBeenLastCalledWith('offline');
      vi.advanceTimersByTime(delayMs);
    }
    expect(hooks.reconnect).toHaveBeenCalledTimes(WORLD_SYNC_RECONNECT_DELAYS_MS.length);

    controller.handleRejection('unavailable');
    expect(hooks.giveUp).toHaveBeenCalledWith('offline');
    expect(hooks.refreshSession).not.toHaveBeenCalled();
  });

  it('resets the budget once the socket is online again', () => {
    const { hooks, controller } = createHooks();
    controller.handleRejection('unavailable');
    vi.advanceTimersByTime(WORLD_SYNC_RECONNECT_DELAYS_MS[0] ?? 0);
    controller.markOnline();

    controller.handleRejection('unavailable');
    vi.advanceTimersByTime((WORLD_SYNC_RECONNECT_DELAYS_MS[0] ?? 0) - 1);
    expect(hooks.reconnect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(hooks.reconnect).toHaveBeenCalledTimes(2);
  });

  it('ignores a pending refresh or timer after cancel (store destroyed or torn down)', async () => {
    const deferred: { resolve?: (value: boolean) => void } = {};
    const { hooks, controller } = createHooks(
      new Promise<boolean>((resolve) => {
        deferred.resolve = resolve;
      }),
    );
    controller.handleRejection('unauthenticated');
    controller.cancel();
    deferred.resolve?.(true);
    await flushPromises();
    vi.runAllTimers();
    expect(hooks.reconnect).not.toHaveBeenCalled();
    expect(hooks.giveUp).not.toHaveBeenCalled();

    controller.handleRejection('unavailable');
    controller.cancel();
    vi.runAllTimers();
    expect(hooks.reconnect).not.toHaveBeenCalled();
  });
});
