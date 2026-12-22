import type { ReadinessChecks } from '../../infra/infra-probes.service';

/** Tempo em que um resultado de readiness é reaproveitado entre chamadas. */
export const READINESS_CACHE_TTL_MS = 5_000;

/**
 * Sem tráfego de jogo, Postgres e Redis são o que derruba a API; Kafka (só
 * e-mails e ticker) e S3 (só livros) entram como "degradado", com 200, para
 * não tirar o jogo inteiro de rotação.
 */
export const CRITICAL_READINESS_DEPENDENCIES = ['postgres', 'redis'] as const;

/**
 * Guarda o último resultado por alguns segundos e divide uma única sondagem
 * entre chamadas simultâneas: cada /health/ready fazia PING no Redis e 2
 * HeadBucket no S3, e a rota é pública.
 */
export class ReadinessCache {
  private cached: {
    readonly atMs: number;
    readonly checks: ReadinessChecks;
  } | null = null;
  private inFlight: Promise<ReadinessChecks> | null = null;

  constructor(
    private readonly probe: () => Promise<ReadinessChecks>,
    private readonly ttlMs = READINESS_CACHE_TTL_MS,
    private readonly nowMs: () => number = Date.now,
  ) {}

  get(): Promise<ReadinessChecks> {
    if (this.cached && this.nowMs() - this.cached.atMs < this.ttlMs) {
      return Promise.resolve(this.cached.checks);
    }
    this.inFlight ??= this.probe()
      .then((checks) => {
        this.cached = { atMs: this.nowMs(), checks };
        return checks;
      })
      .finally(() => {
        this.inFlight = null;
      });
    return this.inFlight;
  }
}

export function areCriticalDependenciesUp(checks: ReadinessChecks): boolean {
  return CRITICAL_READINESS_DEPENDENCIES.every(
    (name) => checks[name].status === 'up',
  );
}
