import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import type { WorldMapId, WorldMapLayout } from '@covenant/shared';
import {
  type AtlasMapDiskCache,
  type IdleYield,
  atlasImageMatchesWorld,
  bakedAtlasMapUrl,
  loadBakedAtlasImage,
  openAtlasMapDiskCache,
  yieldToIdle,
} from './world-atlas-map.image';
import { type AtlasMapRaster, AtlasMapRasterCache } from './world-atlas-map.model';

export interface AtlasMapImageSources {
  readonly loadBaked: (url: string, pixels: number) => Promise<Uint8ClampedArray | null>;
  readonly openDisk: () => Promise<AtlasMapDiskCache | null>;
  readonly idle: IdleYield;
}

export const ATLAS_MAP_IMAGE_SOURCES = new InjectionToken<AtlasMapImageSources>(
  'ATLAS_MAP_IMAGE_SOURCES',
  {
    providedIn: 'root',
    factory: () => ({
      loadBaked: loadBakedAtlasImage,
      openDisk: () => openAtlasMapDiskCache(),
      idle: yieldToIdle,
    }),
  },
);

/**
 * Guarda os mapas pintados enquanto o jogo está aberto (fechar e abrir o mapa não repinta) e,
 * para o mundo inteiro, abre de uma imagem pronta: a gerada no build ou a guardada no disco.
 */
@Injectable({ providedIn: 'root' })
export class AtlasMapRasterStore {
  private readonly sources = inject(ATLAS_MAP_IMAGE_SOURCES);
  private readonly caches = new Map<WorldMapId, AtlasMapRasterCache>();
  private readonly preparing = new Map<WorldMapId, Promise<void>>();
  private readonly settled = new Set<WorldMapId>();
  private disk: Promise<AtlasMapDiskCache | null> | null = null;
  private readonly revisionSignal = signal(0);

  /** Muda quando um mapa é trocado por uma imagem pronta: a tela redesenha na hora. */
  readonly revision = this.revisionSignal.asReadonly();

  cacheFor(layout: WorldMapLayout): AtlasMapRasterCache {
    let cache = this.caches.get(layout.mapId);
    if (!cache) {
      cache = new AtlasMapRasterCache(layout);
      this.caches.set(layout.mapId, cache);
    }
    return cache;
  }

  /** Deixa o mapa do mundo pronto antes de o jogador abrir; chamar de novo não refaz nada. */
  prepare(layout: WorldMapLayout): Promise<void> {
    const pending = this.preparing.get(layout.mapId);
    if (pending) return pending;
    const job = this.loadWorldImage(layout).catch(() => undefined);
    this.preparing.set(layout.mapId, job);
    return job;
  }

  /** Guarda no disco o mundo inteiro pintado aqui, para a próxima vez abrir pronto. */
  remember(raster: AtlasMapRaster): void {
    if (raster.view.kind !== 'mundo' || !raster.done || this.settled.has(raster.mapId)) return;
    this.settled.add(raster.mapId);
    void this.openDisk()
      .then((disk) => disk?.write(raster.mapId, raster.rgba))
      .catch(() => undefined);
  }

  private async loadWorldImage(layout: WorldMapLayout): Promise<void> {
    const world = this.cacheFor(layout).rasterFor('mundo', null);
    const baked = await this.sources.loadBaked(bakedAtlasMapUrl(layout.mapId), world.view.pixels);
    if (await this.fillIfCurrent(world, baked)) return;
    const disk = await this.openDisk();
    const stored = await disk?.read(layout.mapId).catch(() => null);
    await this.fillIfCurrent(world, stored ?? null);
  }

  private async fillIfCurrent(
    world: AtlasMapRaster,
    rgba: Uint8ClampedArray | null,
  ): Promise<boolean> {
    if (!rgba || world.done) return world.done;
    if (!(await atlasImageMatchesWorld(world, rgba, this.sources.idle))) return false;
    if (!world.done) {
      world.fill(rgba);
      this.settled.add(world.mapId);
      this.revisionSignal.update((value) => value + 1);
    }
    return true;
  }

  private openDisk(): Promise<AtlasMapDiskCache | null> {
    this.disk ??= this.sources.openDisk().catch(() => null);
    return this.disk;
  }
}
