import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorldIdlePreloaderService } from './world-idle-preloader.service';

describe('WorldIdlePreloaderService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('skips preloading on automated browsers, saveData and slow 2g connections', () => {
    const service = TestBed.inject(WorldIdlePreloaderService);
    const loadWorldPage = vi.fn(() => Promise.resolve());
    const loadHavok = vi.fn(() => Promise.resolve());
    const fetchAsset = vi.fn(() => Promise.resolve(new Response(new Uint8Array(4))));

    service.schedule({
      isBrowser: true,
      navigator: { webdriver: true } as unknown as Navigator,
      loadWorldPage,
      loadHavok,
      fetchAsset,
    });
    service.schedule({
      isBrowser: true,
      navigator: { webdriver: false, connection: { saveData: true } } as unknown as Navigator,
      loadWorldPage,
      loadHavok,
      fetchAsset,
    });
    service.schedule({
      isBrowser: true,
      navigator: {
        webdriver: false,
        connection: { effectiveType: '2g' },
      } as unknown as Navigator,
      loadWorldPage,
      loadHavok,
      fetchAsset,
    });

    vi.runAllTimers();
    expect(loadWorldPage).not.toHaveBeenCalled();
    expect(loadHavok).not.toHaveBeenCalled();
    expect(fetchAsset).not.toHaveBeenCalled();
  });

  it('preloads world chunk, havok and terrain textures once on idle', async () => {
    const service = TestBed.inject(WorldIdlePreloaderService);
    const loadWorldPage = vi.fn(() => Promise.resolve());
    const loadHavok = vi.fn(() => Promise.resolve());
    const fetchAsset = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response(new Uint8Array(4))),
    );
    const nav = { webdriver: false } as unknown as Navigator;

    service.schedule({ isBrowser: true, navigator: nav, loadWorldPage, loadHavok, fetchAsset });
    service.schedule({ isBrowser: true, navigator: nav, loadWorldPage, loadHavok, fetchAsset });

    await vi.runAllTimersAsync();
    expect(loadWorldPage).toHaveBeenCalledTimes(1);
    expect(loadHavok).toHaveBeenCalledTimes(1);
    expect(fetchAsset).toHaveBeenCalled();
    const firstUrl = fetchAsset.mock.calls[0]?.[0];
    expect(firstUrl?.startsWith('/assets/game/textures/terrain/tex_terreno_')).toBe(true);
    expect(firstUrl?.endsWith('.ktx2')).toBe(true);

    // Após concluir, não reagenda.
    service.schedule({ isBrowser: true, navigator: nav, loadWorldPage, loadHavok, fetchAsset });
    await vi.runAllTimersAsync();
    expect(loadWorldPage).toHaveBeenCalledTimes(1);
  });

  it('cancels pending timer and allows rescheduling later', async () => {
    const service = TestBed.inject(WorldIdlePreloaderService);
    const loadWorldPage = vi.fn(() => Promise.resolve());
    const loadHavok = vi.fn(() => Promise.resolve());
    const fetchAsset = vi.fn(() => Promise.resolve(new Response(new Uint8Array(4))));
    const nav = { webdriver: false } as unknown as Navigator;

    service.schedule({ isBrowser: true, navigator: nav, loadWorldPage, loadHavok, fetchAsset });
    service.cancel();
    await vi.runAllTimersAsync();
    expect(loadWorldPage).not.toHaveBeenCalled();

    service.schedule({ isBrowser: true, navigator: nav, loadWorldPage, loadHavok, fetchAsset });
    await vi.runAllTimersAsync();
    expect(loadWorldPage).toHaveBeenCalledTimes(1);
  });
});
