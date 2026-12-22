import type { ConfigService } from '@nestjs/config';
import type { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import type { TelemetryMetricsPort } from '../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../config/env.schema';
import { RedisService } from './redis.service';

type Listener = (...args: unknown[]) => void;

interface FakeRedisClient {
  status: string;
  readonly listeners: Map<string, Listener[]>;
  readonly on: jest.Mock;
  readonly once: jest.Mock;
  readonly off: jest.Mock;
  readonly connect: jest.Mock;
  readonly ping: jest.Mock;
  readonly get: jest.Mock;
  readonly set: jest.Mock;
  readonly del: jest.Mock;
  readonly getdel: jest.Mock;
  readonly smembers: jest.Mock;
  readonly srem: jest.Mock;
  readonly eval: jest.Mock;
  readonly multi: jest.Mock;
  readonly quit: jest.Mock;
  readonly disconnect: jest.Mock;
  readonly info: jest.Mock;
  readonly dbsize: jest.Mock;
  readonly scan: jest.Mock;
  readonly ttl: jest.Mock;
  readonly unlink: jest.Mock;
  emit(event: string, ...args: unknown[]): void;
}

const pipeline = {
  sadd: jest.fn(),
  expire: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  exec: jest.fn().mockResolvedValue([]),
};

function createFakeClient(): FakeRedisClient {
  const listeners = new Map<string, Listener[]>();
  const addListener = (event: string, listener: Listener) => {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  };
  const client: FakeRedisClient = {
    status: 'ready',
    listeners,
    on: jest.fn(addListener),
    once: jest.fn(addListener),
    off: jest.fn((event: string, listener: Listener) => {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((item) => item !== listener),
      );
    }),
    connect: jest.fn(() => {
      client.status = 'ready';
      return Promise.resolve();
    }),
    ping: jest.fn().mockResolvedValue('PONG'),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    getdel: jest.fn().mockResolvedValue(null),
    smembers: jest.fn().mockResolvedValue([]),
    srem: jest.fn().mockResolvedValue(1),
    eval: jest.fn().mockResolvedValue(1),
    multi: jest.fn(() => pipeline),
    quit: jest.fn().mockResolvedValue('OK'),
    disconnect: jest.fn(),
    info: jest.fn().mockResolvedValue(''),
    dbsize: jest.fn().mockResolvedValue(0),
    scan: jest.fn().mockResolvedValue(['0', []]),
    ttl: jest.fn().mockResolvedValue(-1),
    unlink: jest.fn().mockResolvedValue(0),
    emit: (event: string, ...args: unknown[]) => {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args);
      }
    },
  };
  return client;
}

const fakeClients: FakeRedisClient[] = [];

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn(() => {
    const client = createFakeClient();
    fakeClients.push(client);
    return client;
  }),
}));

const REDIS_URL = 'redis://redis:6379';

function createService(options?: {
  readonly telemetry?: TelemetryMetricsPort;
  readonly logger?: StructuredLoggerService;
}): { readonly service: RedisService; readonly client: FakeRedisClient } {
  const config = {
    get: jest.fn(() => REDIS_URL),
  } as unknown as ConfigService<ApiEnvConfig, true>;
  const service = new RedisService(config, options?.telemetry, options?.logger);
  const client = fakeClients.at(-1);
  if (!client) {
    throw new Error('O cliente Redis falso não foi criado.');
  }
  return { service, client };
}

describe('RedisService — conexão sob demanda', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fakeClients.length = 0;
  });

  it('não reconecta quando o cliente já está pronto', async () => {
    const { service, client } = createService();

    await expect(service.ping()).resolves.toBe('PONG');

    expect(client.connect).not.toHaveBeenCalled();
  });

  it('chama connect() uma vez só para chamadas simultâneas a partir de "wait"', async () => {
    const { service, client } = createService();
    client.status = 'wait';

    await Promise.all([service.ensureConnected(), service.ensureConnected()]);

    expect(client.connect).toHaveBeenCalledTimes(1);
  });

  it('volta a chamar connect() depois que a conexão terminou ("end")', async () => {
    const { service, client } = createService();
    client.status = 'end';

    await service.ensureConnected();

    expect(client.connect).toHaveBeenCalledTimes(1);
  });

  it('espera o evento "ready" quando o cliente ainda está conectando', async () => {
    const { service, client } = createService();
    client.status = 'connecting';

    const pending = service.ensureConnected();
    client.status = 'ready';
    client.emit('ready');

    await expect(pending).resolves.toBeUndefined();
    expect(client.connect).not.toHaveBeenCalled();
  });

  it('libera a promessa pendente depois de uma falha, para a próxima tentativa', async () => {
    const { service, client } = createService();
    client.status = 'wait';
    client.connect.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(service.ensureConnected()).rejects.toThrow('ECONNREFUSED');
    await expect(service.ensureConnected()).resolves.toBeUndefined();

    expect(client.connect).toHaveBeenCalledTimes(2);
  });

  it('registra erros do cliente no logger com código estável', () => {
    const logger = { emitEvent: jest.fn() };
    const { client } = createService({
      logger: logger as unknown as StructuredLoggerService,
    });

    client.emit('error', new Error('socket fechado'));

    expect(logger.emitEvent).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('socket fechado'),
      { context: 'RedisService', errorCode: 'REDIS_CLIENT_ERROR' },
    );
  });
});

describe('RedisService — chaves de texto e JSON', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fakeClients.length = 0;
  });

  it('grava com EX e só confirma o NX quando o Redis responde OK', async () => {
    const { service, client } = createService();
    client.set
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce('OK')
      .mockResolvedValueOnce(null);

    await service.setStringEx('otp:1', 60, '123456');
    await expect(service.setStringNxEx('lock:1', 30, 'a')).resolves.toBe(true);
    await expect(service.setStringNxEx('lock:1', 30, 'b')).resolves.toBe(false);

    expect(client.set).toHaveBeenNthCalledWith(1, 'otp:1', '123456', 'EX', 60);
    expect(client.set).toHaveBeenNthCalledWith(
      2,
      'lock:1',
      'a',
      'EX',
      30,
      'NX',
    );
  });

  it('não vai ao Redis para apagar uma lista vazia de chaves', async () => {
    const { service, client } = createService();

    await expect(service.delKeys()).resolves.toBe(0);
    await expect(service.delKeys('a', 'b')).resolves.toBe(1);

    expect(client.del).toHaveBeenCalledTimes(1);
    expect(client.del).toHaveBeenCalledWith('a', 'b');
  });

  it('consome com GETDEL e devolve null para JSON ilegível', async () => {
    const { service, client } = createService();
    client.getdel
      .mockResolvedValueOnce('{"step":2}')
      .mockResolvedValueOnce('{quebrado');

    await expect(service.consumeJson('oauth:state')).resolves.toEqual({
      step: 2,
    });
    await expect(service.consumeJson('oauth:state')).resolves.toBeNull();
  });

  it('serializa e lê JSON com TTL', async () => {
    const { service, client } = createService();
    client.get.mockResolvedValueOnce('{"keys":[1]}');

    await service.setJsonEx('jwks', 3600, { keys: [1] });
    await expect(service.getJson('jwks')).resolves.toEqual({ keys: [1] });

    expect(client.set).toHaveBeenCalledWith('jwks', '{"keys":[1]}', 'EX', 3600);
  });

  it('passa cada operação rastreada pelo span de telemetria', async () => {
    const withSpan = jest.fn(
      (_name: string, _attrs: unknown, fn: () => Promise<unknown>) => fn(),
    );
    const { service, client } = createService({
      telemetry: { withSpan } as unknown as TelemetryMetricsPort,
    });
    client.get.mockResolvedValueOnce('valor');

    await expect(service.getString('k')).resolves.toBe('valor');

    expect(withSpan).toHaveBeenCalledWith(
      'redis.get',
      { 'db.system': 'redis', 'db.operation.name': 'get' },
      expect.any(Function),
    );
  });
});

describe('RedisService — conjuntos, locks e contadores', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fakeClients.length = 0;
  });

  it('adiciona ao conjunto e renova o TTL na mesma transação', async () => {
    const { service } = createService();

    await service.addToSetWithTtl('sessions:acc-1', 'sid-1', 900);

    expect(pipeline.sadd).toHaveBeenCalledWith('sessions:acc-1', 'sid-1');
    expect(pipeline.expire).toHaveBeenCalledWith('sessions:acc-1', 900);
    expect(pipeline.exec).toHaveBeenCalledTimes(1);
  });

  it('lê membros e ignora remoção sem membros', async () => {
    const { service, client } = createService();
    client.smembers.mockResolvedValueOnce(['sid-1']);

    await expect(service.getSetMembers('s')).resolves.toEqual(['sid-1']);
    await service.removeSetMembers('s');
    await service.removeSetMembers('s', 'sid-1');

    expect(client.srem).toHaveBeenCalledTimes(1);
    expect(client.srem).toHaveBeenCalledWith('s', 'sid-1');
  });

  it('adquire o lease de forma atômica e o libera sem apagar o marcador concluído', async () => {
    const { service, client } = createService();
    client.eval.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

    await expect(
      service.acquireIdempotencyLock('emails', 'evt-1'),
    ).resolves.toBe(true);
    await expect(
      service.acquireIdempotencyLock('emails', 'evt-1', 60),
    ).resolves.toBe(false);
    await service.releaseIdempotencyLock('emails', 'evt-1');

    expect(client.eval).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("redis.call('EXISTS', KEYS[1])"),
      2,
      'idemp:emails:evt-1',
      'idemp:lease:emails:evt-1',
      '120',
    );
    expect(client.eval).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      2,
      'idemp:emails:evt-1',
      'idemp:lease:emails:evt-1',
      '60',
    );
    expect(client.del).toHaveBeenCalledWith('idemp:lease:emails:evt-1');
    expect(client.del).not.toHaveBeenCalledWith('idemp:emails:evt-1');
  });

  it('grava o marcador concluído de 24 h e apaga o lease na mesma transação', async () => {
    const { service, client } = createService();
    pipeline.exec.mockResolvedValueOnce([
      [null, 'OK'],
      [null, 1],
    ]);

    await service.markIdempotencyDone('emails', 'evt-1');

    expect(client.multi).toHaveBeenCalled();
    expect(pipeline.set).toHaveBeenCalledWith(
      'idemp:emails:evt-1',
      '1',
      'EX',
      86_400,
    );
    expect(pipeline.del).toHaveBeenCalledWith('idemp:lease:emails:evt-1');
  });

  it('propaga falha da transação do marcador concluído', async () => {
    const { service } = createService();
    pipeline.exec.mockResolvedValueOnce(null);

    await expect(
      service.markIdempotencyDone('emails', 'evt-1'),
    ).rejects.toThrow('idempotency_done');
  });

  it('incrementa contadores pelo script Lua atômico', async () => {
    const { service, client } = createService();
    client.eval.mockResolvedValueOnce(3).mockResolvedValueOnce(15);

    await expect(
      service.incrementCounterWithTtl('mfa:fail', 300),
    ).resolves.toBe(3);
    await expect(service.incrementByWithTtl('bytes', 10.9, 60)).resolves.toBe(
      15,
    );

    expect(client.eval).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      1,
      'mfa:fail',
      '300',
    );
    expect(client.eval).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      1,
      'bytes',
      '10',
      '60',
    );
  });

  it('promove sessão MFA via script Lua atômico (write-before-delete)', async () => {
    const { service, client } = createService();
    client.eval.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const input = {
      oldKey: 'sess:old',
      newKey: 'sess:new',
      indexKey: 'account_sessions:acc-1',
      oldSidHash: 'old',
      newSidHash: 'new',
      expectedAccountId: 'acc-1',
      expectedState: 'MFA_PENDING',
      promotedValue: { state: 'AUTHENTICATED', accountId: 'acc-1' },
      ttlSeconds: 900,
    };

    await expect(service.promoteSession(input)).resolves.toBe(true);
    await expect(service.promoteSession(input)).resolves.toBe(false);
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('SET', KEYS[2]"),
      3,
      'sess:old',
      'sess:new',
      'account_sessions:acc-1',
      'acc-1',
      'MFA_PENDING',
      'old',
      'new',
      JSON.stringify(input.promotedValue),
      '900',
    );
  });

  it('com delta zero ou negativo só lê o valor atual, sem escrever', async () => {
    const { service, client } = createService();
    client.get.mockResolvedValueOnce('7').mockResolvedValueOnce(null);

    await expect(service.incrementByWithTtl('bytes', 0, 60)).resolves.toBe(7);
    await expect(service.incrementByWithTtl('bytes', -5, 60)).resolves.toBe(0);

    expect(client.eval).not.toHaveBeenCalled();
  });

  it('repassa chaves e argumentos do script na ordem do EVAL', async () => {
    const { service, client } = createService();
    client.eval.mockResolvedValueOnce('ok');

    await expect(
      service.evalScript('custom', 'return 1', ['k1', 'k2'], ['a1']),
    ).resolves.toBe('ok');

    expect(client.eval).toHaveBeenCalledWith('return 1', 2, 'k1', 'k2', 'a1');
  });

  it('aplica o throttle com as chaves de hits e de bloqueio', async () => {
    const { service, client } = createService();
    client.eval.mockResolvedValueOnce([1, 60000, 0, 0]);

    await service.incrementThrottle('ip:1', 60000, 10, 0);

    expect(client.eval).toHaveBeenCalledWith(
      expect.any(String),
      2,
      'rl:hits:ip:1',
      'rl:block:ip:1',
      '60000',
      '10',
      '0',
    );
  });
});

describe('RedisService — painel admin e desligamento', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    fakeClients.length = 0;
  });

  it('monta o resumo do painel admin a partir do INFO e do DBSIZE', async () => {
    const { service, client } = createService();
    client.info.mockImplementation((section: string) =>
      Promise.resolve(
        section === 'memory'
          ? 'used_memory_human:1.5M\r\n'
          : 'keyspace_hits:3\r\nkeyspace_misses:1\r\n',
      ),
    );
    client.dbsize.mockResolvedValueOnce(42);

    const summary = await service.inspectAdminSummary([], {
      prefix: 'world:',
      limit: 10,
    });

    expect(summary).toMatchObject({
      available: true,
      usedMemoryHuman: '1.5M',
      dbSize: 42,
      hitRatio: 0.75,
    });
  });

  it('não chama UNLINK quando o prefixo não tem chaves', async () => {
    const { service, client } = createService();

    await expect(service.unlinkCachePrefix('world:presence:')).resolves.toBe(0);

    expect(client.unlink).not.toHaveBeenCalled();
  });

  it('não fecha um cliente que nunca conectou ou já terminou', async () => {
    const { service, client } = createService();
    client.status = 'wait';

    await service.onModuleDestroy();
    client.status = 'end';
    await service.onModuleDestroy();

    expect(client.quit).not.toHaveBeenCalled();
  });

  it('desconecta à força quando o QUIT falha', async () => {
    const { service, client } = createService();
    client.quit.mockRejectedValueOnce(new Error('timeout'));

    await service.onModuleDestroy();

    expect(client.quit).toHaveBeenCalledTimes(1);
    expect(client.disconnect).toHaveBeenCalledTimes(1);
  });
});
