import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isAutomatedBrowser } from '../engine-ports/babylon-backend.util';
import {
  PAINTED_TERRAIN_LOOK,
  TERRAIN_LAYERS,
} from '../../features/world-sandbox/services/world-terrain-layers';

const IDLE_CALLBACK_TIMEOUT_MS = 2_000;
const FALLBACK_DELAY_MS = 1_200;
const TERRAIN_TEXTURE_FORMAT = 'webp';

interface NetworkConnectionLike {
  readonly saveData?: boolean;
  readonly effectiveType?: string;
}

interface IdleSchedulerGlobal {
  requestIdleCallback?: (cb: () => void, options?: { readonly timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
}

export interface WorldIdlePreloaderDeps {
  readonly isBrowser?: boolean;
  readonly navigator?: Navigator;
  readonly loadWorldPage?: () => Promise<unknown>;
  readonly loadHavok?: () => Promise<unknown>;
  readonly fetchAsset?: (url: string, init: RequestInit) => Promise<Response>;
}

function shouldSkipPreload(nav: Navigator | undefined): boolean {
  if (!nav || isAutomatedBrowser(nav)) return true;
  const conn = (nav as Navigator & { readonly connection?: NetworkConnectionLike }).connection;
  if (conn?.saveData) return true;
  return conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g';
}

function defaultTerrainTextureUrls(): readonly string[] {
  return TERRAIN_LAYERS.map(
    (layer) =>
      `/${PAINTED_TERRAIN_LOOK.textureRoot}/tex_terreno_${PAINTED_TERRAIN_LOOK.textureFor[layer]}.${TERRAIN_TEXTURE_FORMAT}`,
  );
}

function debugPreloadError(step: string, error: unknown): void {
  const reason = error instanceof Error ? error.name : 'UnknownError';
  console.debug(`[WorldIdlePreloader] Pré-carga ociosa ignorada em ${step} (${reason}).`);
}

function warmTerrainTextures(
  fetchAsset: (url: string, init: RequestInit) => Promise<Response>,
  signal: AbortSignal,
): Promise<unknown> {
  const urls = defaultTerrainTextureUrls();
  return Promise.allSettled(
    urls.map(async (url) => {
      const response = await fetchAsset(url, { priority: 'low', signal } as RequestInit);
      if (!response.ok) return;
      await response.arrayBuffer();
    }),
  );
}

/**
 * Pré-aquece em segundo plano (apenas em tempo ocioso no Hub) o chunk JS do mundo,
 * o módulo WASM do Havok e as texturas de terreno no cache HTTP do navegador,
 * reduzindo o tempo da primeira entrada em `/mundo/explorar`.
 */
@Injectable({ providedIn: 'root' })
export class WorldIdlePreloaderService {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private completed = false;
  private running = false;
  private idleHandle: number | null = null;
  private timeoutHandle: ReturnType<typeof globalThis.setTimeout> | null = null;
  private abortController: AbortController | null = null;

  schedule(deps: WorldIdlePreloaderDeps = {}): void {
    if (this.completed || this.running) return;
    const browser = deps.isBrowser ?? this.isBrowser;
    const nav = deps.navigator ?? globalThis.navigator;
    if (!browser || shouldSkipPreload(nav)) return;
    this.running = true;
    const scheduler = globalThis as typeof globalThis & IdleSchedulerGlobal;
    const trigger = (): void => {
      this.idleHandle = null;
      this.timeoutHandle = null;
      void this.runPreload(deps);
    };
    if (typeof scheduler.requestIdleCallback === 'function') {
      this.idleHandle = scheduler.requestIdleCallback(trigger, {
        timeout: IDLE_CALLBACK_TIMEOUT_MS,
      });
      return;
    }
    this.timeoutHandle = globalThis.setTimeout(trigger, FALLBACK_DELAY_MS);
  }

  cancel(): void {
    const scheduler = globalThis as typeof globalThis & IdleSchedulerGlobal;
    if (this.idleHandle !== null && typeof scheduler.cancelIdleCallback === 'function') {
      scheduler.cancelIdleCallback(this.idleHandle);
      this.idleHandle = null;
    }
    if (this.timeoutHandle !== null) {
      globalThis.clearTimeout(this.timeoutHandle);
      this.timeoutHandle = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (!this.completed) this.running = false;
  }

  private async runPreload(deps: WorldIdlePreloaderDeps): Promise<void> {
    const controller = new AbortController();
    this.abortController = controller;
    const loadWorldPage =
      deps.loadWorldPage ??
      (() => import('../../features/world-sandbox/world-sandbox-page.component'));
    const loadHavok =
      deps.loadHavok ??
      (async () => {
        const mod = await import('../engine-ports/babylon-physics.util');
        return mod.loadHavokModule();
      });
    const fetchAsset = deps.fetchAsset ?? ((url, init) => globalThis.fetch(url, init));
    const results = await Promise.allSettled([
      loadWorldPage(),
      loadHavok(),
      warmTerrainTextures(fetchAsset, controller.signal),
    ]);
    const labels = ['world-page', 'havok', 'terrain-textures'] as const;
    results.forEach((result, index) => {
      if (result.status === 'rejected' && !controller.signal.aborted) {
        debugPreloadError(labels[index] ?? 'unknown', result.reason);
      }
    });
    if (this.abortController === controller) this.abortController = null;
    if (!controller.signal.aborted) this.completed = true;
    this.running = false;
  }
}
