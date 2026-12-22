import type { Injector } from '@angular/core';
import { WORLD_SYNC_ERROR_CODES, WorldSyncErrorSchema } from '@covenant/shared';
import { firstValueFrom } from 'rxjs';
import { AuthStore } from '../../../core/stores/auth.store';

/** Espera antes de cada nova tentativa de conexão (backoff exponencial, 3 tentativas). */
export const WORLD_SYNC_RECONNECT_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000];

/** Recusa do servidor: sessão inválida (renova uma vez) ou falha transitória (só tenta de novo). */
export type WorldSyncRejection = 'unauthenticated' | 'unavailable';

export type WorldSyncFailureStatus = 'offline' | 'unauthenticated';
export type WorldSyncRecoveryStatus = WorldSyncFailureStatus | 'connecting';

/** Classifica o `connect_error`; `null` = erro de transporte que o socket.io já repete sozinho. */
export function classifyConnectError(err: Error | undefined): WorldSyncRejection | null {
  if (err?.message === WORLD_SYNC_ERROR_CODES.UNAUTHENTICATED) return 'unauthenticated';
  if (err?.message === WORLD_SYNC_ERROR_CODES.SYNC_UNAVAILABLE) return 'unavailable';
  return null;
}

/** `world:sync-error`: só `UNAUTHENTICATED` renova a sessão; o resto (limite, infra) é transitório. */
export function classifySyncError(raw: unknown): WorldSyncRejection {
  const parsed = WorldSyncErrorSchema.safeParse(raw);
  return parsed.success && parsed.data.code === WORLD_SYNC_ERROR_CODES.UNAUTHENTICATED
    ? 'unauthenticated'
    : 'unavailable';
}

/**
 * Renova a sessão pelo mesmo refresh singleflight do interceptor HTTP. O
 * AuthStore só é resolvido aqui, para quem só lê o store não puxar HttpClient.
 * Visitante não tem sessão para renovar.
 */
export function createWorldSyncSessionRefresher(injector: Injector): () => Promise<boolean> {
  return () => {
    const auth = injector.get(AuthStore);
    if (!auth.isAuthenticated()) return Promise.resolve(false);
    return firstValueFrom(auth.refreshSession(), { defaultValue: false });
  };
}

export interface WorldSyncRecoveryHooks {
  /** Renova a sessão HTTP; `true` quando o cookie novo já está valendo. */
  readonly refreshSession: () => Promise<boolean>;
  /** Reabre o socket atual (o handshake novo leva o cookie renovado). */
  readonly reconnect: () => void;
  /** Desiste: derruba o socket por completo para um `connect()` futuro funcionar. */
  readonly giveUp: (status: WorldSyncFailureStatus) => void;
  readonly setStatus: (status: WorldSyncRecoveryStatus) => void;
}

/**
 * Recuperação do world-sync depois de uma recusa do servidor: no máximo um
 * refresh de sessão por ciclo e poucas reconexões com backoff. `cancel()`
 * invalida timers e refresh pendente (destroy, troca de mapa, desistência).
 */
export class WorldSyncRecoveryController {
  private refreshUsed = false;
  private attempt = 0;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly hooks: WorldSyncRecoveryHooks,
    private readonly delaysMs: readonly number[] = WORLD_SYNC_RECONNECT_DELAYS_MS,
  ) {}

  /** Conexão aceita: zera o backoff e libera um novo refresh no futuro. */
  markOnline(): void {
    this.clearTimer();
    this.attempt = 0;
    this.refreshUsed = false;
  }

  cancel(): void {
    this.generation += 1;
    this.markOnline();
  }

  handleRejection(kind: WorldSyncRejection): void {
    if (kind === 'unavailable') {
      this.hooks.setStatus('offline');
      this.retryOrGiveUp('offline');
      return;
    }
    this.clearTimer();
    this.hooks.setStatus('unauthenticated');
    if (this.refreshUsed) {
      this.hooks.giveUp('unauthenticated');
      return;
    }
    this.refreshUsed = true;
    const generation = this.generation;
    this.hooks.refreshSession().then(
      (refreshed) => this.afterRefresh(generation, refreshed),
      (error: unknown) => {
        const reason = error instanceof Error ? error.name : 'UnknownError';
        console.warn(`[WorldSyncRecovery] Falha ao renovar a sessão (${reason}).`);
        this.afterRefresh(generation, false);
      },
    );
  }

  private afterRefresh(generation: number, refreshed: boolean): void {
    if (generation !== this.generation) return;
    if (!refreshed) {
      this.hooks.giveUp('unauthenticated');
      return;
    }
    this.retryOrGiveUp('unauthenticated');
  }

  private retryOrGiveUp(status: WorldSyncFailureStatus): void {
    this.clearTimer();
    const delayMs = this.delaysMs[this.attempt];
    if (delayMs === undefined) {
      this.hooks.giveUp(status);
      return;
    }
    this.attempt += 1;
    const generation = this.generation;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (generation !== this.generation) return;
      this.hooks.setStatus('connecting');
      this.hooks.reconnect();
    }, delayMs);
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
