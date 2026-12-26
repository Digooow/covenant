import {
  type AtlasMapColor,
  type WorldMapId,
  type WorldMapLayout,
  type WorldPlanarPoint,
  sampleAtlasMapColor,
  worldPeriod,
  worldSpawnPosition,
  wrappedPlanarDelta,
} from '@covenant/shared';

export type AtlasMapViewKind = 'mundo' | 'arredores';

export interface AtlasMapView {
  readonly kind: AtlasMapViewKind;
  readonly center: WorldPlanarPoint;
  readonly sizeM: number;
  readonly pixels: number;
}

export interface AtlasMapFraction {
  readonly u: number;
  readonly v: number;
}

export const ATLAS_MAP_CONFIG = {
  WORLD_PIXELS: 288,
  NEARBY_PIXELS: 256,
  NEARBY_SIZE_M: 1_024,
  NEARBY_REUSE_SHARE: 0.2,
  RGBA_STRIDE: 4,
  OPAQUE: 255,
  CLOCK_CHECK_EVERY_PIXELS: 32,
  WORKER_SLICE_PIXELS: 2_048,
} as const;

export interface AtlasMapPaintRequest {
  readonly mapId: WorldMapId;
  readonly view: AtlasMapView;
  readonly fromPixel: number;
  /** Fim (exclusivo) da faixa deste worker; sem ele, até o último pixel. */
  readonly toPixel?: number;
}

export interface AtlasMapPaintSlice {
  readonly start: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}

export function worldAtlasView(layout: WorldMapLayout): AtlasMapView {
  const period = worldPeriod(layout);
  const spawn = worldSpawnPosition(layout);
  return {
    kind: 'mundo',
    center: { x: spawn.x, z: spawn.z },
    sizeM: Math.min(period.x, period.z),
    pixels: ATLAS_MAP_CONFIG.WORLD_PIXELS,
  };
}

export function nearbyAtlasView(center: WorldPlanarPoint): AtlasMapView {
  return {
    kind: 'arredores',
    center,
    sizeM: ATLAS_MAP_CONFIG.NEARBY_SIZE_M,
    pixels: ATLAS_MAP_CONFIG.NEARBY_PIXELS,
  };
}

export function atlasPointAt(view: AtlasMapView, fraction: AtlasMapFraction): WorldPlanarPoint {
  return {
    x: view.center.x + (fraction.u - 0.5) * view.sizeM,
    z: view.center.z + (0.5 - fraction.v) * view.sizeM,
  };
}

export function atlasFractionOf(
  layout: WorldMapLayout,
  view: AtlasMapView,
  point: WorldPlanarPoint,
): AtlasMapFraction | null {
  const delta = wrappedPlanarDelta(layout, view.center, point);
  const fraction = { u: 0.5 + delta.x / view.sizeM, v: 0.5 - delta.z / view.sizeM };
  const inside = fraction.u >= 0 && fraction.u <= 1 && fraction.v >= 0 && fraction.v <= 1;
  return inside ? fraction : null;
}

function coversNearby(
  layout: WorldMapLayout,
  view: AtlasMapView,
  player: WorldPlanarPoint,
): boolean {
  const delta = wrappedPlanarDelta(layout, view.center, player);
  const reach = view.sizeM * ATLAS_MAP_CONFIG.NEARBY_REUSE_SHARE;
  return Math.abs(delta.x) <= reach && Math.abs(delta.z) <= reach;
}

export type AtlasMapClock = () => number;

export class AtlasMapRaster {
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  private painted = 0;
  /** Pixels que chegaram dos workers, em faixas fora de ordem. */
  private absorbed = 0;
  private readonly total: number;

  constructor(
    private readonly layout: WorldMapLayout,
    readonly view: AtlasMapView,
  ) {
    this.total = view.pixels * view.pixels;
    this.rgba = new Uint8ClampedArray(this.total * ATLAS_MAP_CONFIG.RGBA_STRIDE);
  }

  get progress(): number {
    return Math.min(1, (this.painted + this.absorbed) / this.total);
  }

  get done(): boolean {
    return this.painted + this.absorbed >= this.total;
  }

  get totalPixels(): number {
    return this.total;
  }

  /** Esquece as faixas recebidas pela metade: elas são pintadas de novo a partir de `paintedPixels`. */
  discardAbsorbed(): void {
    this.absorbed = 0;
  }

  get paintedPixels(): number {
    return this.painted;
  }

  get mapId(): WorldMapId {
    return this.layout.mapId;
  }

  skipTo(pixel: number): void {
    this.painted = Math.min(this.total, Math.max(this.painted, pixel));
  }

  paintPixels(count: number): void {
    const end = Math.min(this.total, this.painted + count);
    while (this.painted < end) {
      this.paintPixel(this.painted);
      this.painted += 1;
    }
  }

  /** Troca o mapa inteiro por uma imagem pronta (do disco ou do arquivo gerado no build). */
  fill(rgba: Uint8ClampedArray): void {
    if (rgba.length !== this.rgba.length) return;
    this.rgba.set(rgba);
    this.painted = this.total;
    this.absorbed = 0;
  }

  /** Cor que o pixel `index` teria ao ser pintado agora (serve para conferir uma imagem pronta). */
  colorAt(index: number): AtlasMapColor {
    const { pixels, sizeM } = this.view;
    const col = index % pixels;
    const row = Math.floor(index / pixels);
    const point = atlasPointAt(this.view, { u: (col + 0.5) / pixels, v: (row + 0.5) / pixels });
    return sampleAtlasMapColor(this.layout, point, sizeM / pixels);
  }

  absorb(slice: AtlasMapPaintSlice): void {
    this.rgba.set(slice.rgba, slice.start * ATLAS_MAP_CONFIG.RGBA_STRIDE);
    this.absorbed += slice.rgba.length / ATLAS_MAP_CONFIG.RGBA_STRIDE;
  }

  paint(budgetMs: number, clock: AtlasMapClock = () => performance.now()): void {
    const deadline = clock() + budgetMs;
    while (!this.done) {
      this.paintPixel(this.painted);
      this.painted += 1;
      if (this.painted % ATLAS_MAP_CONFIG.CLOCK_CHECK_EVERY_PIXELS === 0 && clock() >= deadline) {
        return;
      }
    }
  }

  private paintPixel(index: number): void {
    const [red, green, blue] = this.colorAt(index);
    const offset = index * ATLAS_MAP_CONFIG.RGBA_STRIDE;
    this.rgba[offset] = red;
    this.rgba[offset + 1] = green;
    this.rgba[offset + 2] = blue;
    this.rgba[offset + 3] = ATLAS_MAP_CONFIG.OPAQUE;
  }
}

export class AtlasMapRasterCache {
  private world: AtlasMapRaster | null = null;
  private nearby: AtlasMapRaster | null = null;

  constructor(private readonly layout: WorldMapLayout) {}

  rasterFor(kind: AtlasMapViewKind, player: WorldPlanarPoint | null): AtlasMapRaster {
    if (kind === 'mundo' || !player) {
      this.world ??= new AtlasMapRaster(this.layout, worldAtlasView(this.layout));
      return this.world;
    }
    if (!this.nearby || !coversNearby(this.layout, this.nearby.view, player)) {
      this.nearby = new AtlasMapRaster(this.layout, nearbyAtlasView(player));
    }
    return this.nearby;
  }
}
