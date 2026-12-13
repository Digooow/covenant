import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldPerfSnapshot } from '../../../core/engine-ports/world-perf.port';
import { PrivacyConsentStore } from '../../../core/stores/privacy-consent.store';
import { QualityStore } from '../../../core/stores/quality.store';
import { WorldPerfStore } from '../../../core/stores/world-perf.store';
import { WebTelemetryService } from '../../../core/telemetry/web-telemetry.service';
import { resetBrowserPreferencesState } from '../../../testing/test-fixtures.spec-helper';
import { WorldPerfHudComponent } from './world-perf-hud.component';

function sampleSnapshot(overrides?: Partial<WorldPerfSnapshot>): WorldPerfSnapshot {
  return {
    frames: {
      fpsCurrent: 60,
      fpsAvg: 58.4,
      frameAvgMs: 17.1,
      frameP95Ms: 22.5,
      frameP99Ms: 31.2,
      frameWorst5sMs: 34.0,
      framesOver33Ms: 2,
      framesOver50Ms: 0,
      totalFrames: 180,
      elapsedSec: 5.5,
    },
    cpu: {
      totalMs: 18.4,
      physicsMs: 1.4,
      logicMs: 2.1,
      worldBuildMs: 9.8,
      gpuSubmitMs: 4.2,
      chunkLastMs: 12.1,
      chunkMaxMs: 41.3,
      farTileLastMs: 6.5,
      colliderLastMs: 2.8,
    },
    workers: [],
    gpu: {
      frameMs: 7.4,
      drawCalls: 142,
      activeMeshes: 89,
      triangles: 48200,
      textures: 19,
      renderer: 'ANGLE (NVIDIA GeForce RTX 4080)',
      backend: 'WebGL2',
    },
    memory: {
      jsHeapUsedMb: 128.4,
      jsHeapLimitMb: 2048,
      estTexturesMb: 54.2,
      estGeometryMb: 12.6,
      sceneObjects: 312,
    },
    world: {
      loadedChunks: 25,
      farTiles: 16,
      sceneryObjects: 420,
      chunkBuildsTotal: 25,
    },
    network: {
      remotePlayers: 3,
      messagesPerSec: 15,
      latencyMs: 42,
    },
    bottleneck: 'CPU',
    ...overrides,
  };
}

describe('WorldPerfHudComponent & WorldPerfStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetBrowserPreferencesState();
  });

  function setup() {
    resetBrowserPreferencesState();
    TestBed.configureTestingModule({
      imports: [WorldPerfHudComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(WorldPerfHudComponent);
    const store = TestBed.inject(WorldPerfStore);
    const quality = TestBed.inject(QualityStore);
    fixture.detectChanges();
    return { fixture, store, quality, host: fixture.nativeElement as HTMLElement };
  }

  it('starts closed, toggles via Ctrl+Shift+P, displays live metrics and switches tier', () => {
    const { fixture, store, quality, host } = setup();
    expect(host.querySelector('.perf-hud')).toBeNull();

    store.attachWorld({
      read: () => sampleSnapshot(),
      reset: vi.fn(),
    });
    globalThis.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true, shiftKey: true }),
    );
    fixture.detectChanges();

    const panel = host.querySelector('.perf-hud');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Gargalo: CPU');
    expect(panel?.textContent).toContain('58.4');
    expect(panel?.textContent).toContain('draws');
    expect(panel?.textContent).toContain('Tempo GPU 7.4 ms');
    expect(panel?.textContent).toContain('142');
    expect(panel?.textContent).toContain('ANGLE (NVIDIA GeForce RTX 4080)');
    expect(panel?.textContent).toContain('chunks 25');

    const liteBtn = Array.from(host.querySelectorAll('.perf-hud__tier')).find((btn) =>
      btn.textContent?.includes('Lite'),
    ) as HTMLButtonElement | undefined;
    liteBtn?.click();
    fixture.detectChanges();
    expect(quality.preference()).toBe('lite');
    expect(quality.tier()).toBe('lite');

    store.detachWorld();
  });

  it('copies JSON report to clipboard and sends opt-in RUM summary on detach', async () => {
    const { fixture, store, host } = setup();
    const consent = TestBed.inject(PrivacyConsentStore);
    const telemetry = TestBed.inject(WebTelemetryService);
    const rumSpy = vi.spyOn(telemetry, 'recordWorldPerfSession').mockResolvedValue(true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    consent.acceptAll();
    store.attachWorld({
      read: () => sampleSnapshot(),
      reset: vi.fn(),
    });
    store.open();
    fixture.detectChanges();

    const copyBtn = Array.from(host.querySelectorAll('.perf-hud__btn')).find((btn) =>
      btn.textContent?.includes('Copiar relatório'),
    ) as HTMLButtonElement | undefined;
    copyBtn?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedJson = JSON.parse(writeText.mock.calls[0]?.[0] as string) as {
      readonly snapshot: WorldPerfSnapshot;
    };
    expect(copiedJson.snapshot.world.loadedChunks).toBe(25);
    expect(host.querySelector('.perf-hud__feedback')?.textContent).toContain('Relatório JSON');

    store.detachWorld();
    expect(rumSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        fpsAvg: 58.4,
        frameTimeP99Ms: 31.2,
        framesOver50Ms: 0,
      }),
    );
  });

  it('shows Tempo GPU n/d with an explanatory tooltip when GPU timer query is unavailable', () => {
    const { fixture, store, host } = setup();
    const unavailableSnapshot = sampleSnapshot({
      gpu: {
        frameMs: null,
        drawCalls: 142,
        activeMeshes: 89,
        triangles: 48200,
        textures: 19,
        renderer: 'ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics)',
        backend: 'WebGL2',
      },
    });
    store.attachWorld({
      read: () => unavailableSnapshot,
      reset: vi.fn(),
    });
    store.open();
    fixture.detectChanges();

    const gpuLine = Array.from(host.querySelectorAll('.perf-hud__card dd')).find((el) =>
      el.textContent?.includes('Tempo GPU'),
    );
    expect(gpuLine?.textContent).toContain('Tempo GPU n/d');
    expect(gpuLine?.getAttribute('title')).toContain('EXT_disjoint_timer_query_webgl2');

    store.detachWorld();
  });
});
