import type { Material } from '@babylonjs/core/Materials/material';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import {
  type SpeciesGeometry,
  farFlowerGeometry,
  flowerKitGeometry,
} from './world-flower-geometry.model';
import { FLOWER_SPECIES } from './world-flower-species.model';
import type { GrassRingName } from './world-gen.protocol';
import {
  type BladeClumpGeometry,
  type PlantGeometry,
  averageBladeWidthM,
  bladeClumpGeometry,
  lightShaftGeometry,
  lowTurfGeometry,
} from './world-grass-geometry.model';
import { type BladeLodRanges, appendBladeLods } from './world-grass-blade-lod.model';
import { type TileKey, type TileScatter } from './world-grass-scatter.model';
import { seedGrassGeometry } from './world-ground-herbs.model';
import {
  type GrassMaterialOptions,
  createGrassMaterial,
  createLightShaftMaterial,
} from './world-grass.material';
import {
  CLOSE_GRASS_PROFILES,
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  GROUND_COVER_RULES,
  type GrassProfile,
  HORIZON_GRASS_PROFILES,
} from './world-ground-cover.model';
import { worldFullDetailFor } from './world-full-detail.model';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

export type LayerName = keyof TileScatter;

export interface LayerKit {
  readonly data: VertexData;
  readonly material: Material;
  readonly tinted: boolean;
  readonly topPadM: number;
  /** Versões de longe da touceira, no mesmo buffer de índices. */
  readonly bladeLods?: BladeLodRanges;
}

export interface GrassRing {
  readonly name: GrassRingName;
  readonly ringIndex: number;
  readonly profile: GrassProfile;
  readonly kits: Partial<Record<LayerName, LayerKit>>;
  readonly speciesFlowerKits?: readonly LayerKit[];
  readonly innerM: number;
}

export interface StoredGrassTile {
  readonly ring: GrassRing;
  readonly tile: TileKey;
  readonly sectorKey: string;
  readonly scatter: TileScatter;
  /** Já está na malha do setor (fica desenhado mesmo com o setor na fila para remontar). */
  drawn?: boolean;
}

function toVertexData(geometry: PlantGeometry | SpeciesGeometry | BladeClumpGeometry): VertexData {
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.indices = geometry.indices;
  if ('species' in geometry) data.uvs2 = geometry.species.flatMap((id) => [id, 0]);
  if ('pivots' in geometry) data.uvs2 = geometry.pivots;
  return data;
}

type Fade = GrassMaterialOptions['fade'];

/** Os matinhos rasteiros vão até a borda da faixa perto, como a grama. */
const WEEDS_REACH_SHARE = 1;
const WEEDS_FADE_M = 10;

const tinted = (geometry: PlantGeometry | SpeciesGeometry, material: Material): LayerKit => ({
  data: toVertexData(geometry),
  material,
  tinted: true,
  topPadM: 1.8,
});

/** Camada de lâminas, que ganha as versões de longe. `segments` é o da touceira. */
const bladed = (geometry: PlantGeometry, material: Material, segments = 1): LayerKit => {
  const bladeLods = appendBladeLods(geometry, segments * 2 + 1);
  return { ...tinted(geometry, material), bladeLods };
};

function outerRing(
  scene: Scene,
  [name, ringIndex, profile, inner]: readonly [GrassRingName, number, GrassProfile, GrassProfile],
): GrassRing {
  const cross = GROUND_COVER_RULES.CROSSFADE_M;
  const fade: Fade = [
    inner.radiusM - cross,
    inner.radiusM,
    profile.radiusM - cross,
    profile.radiusM,
  ];
  const material = (kind: string, flowerKit: boolean) =>
    createGrassMaterial(scene, {
      name: `world-${kind}-${name}`,
      fade,
      edgeBlend: true,
      flowerKit,
      withActors: false,
      ...(flowerKit ? {} : { bladeWidthM: averageBladeWidthM(profile.widen, FAR_BLADE_THICK) }),
    });
  return {
    name,
    ringIndex,
    profile,
    innerM: inner.radiusM - cross,
    kits: {
      grass: bladed(
        bladeClumpGeometry(profile.blades, profile.widen, 1, FAR_BLADE_THICK),
        material('grass', false),
      ),
      ...(ringIndex === 1
        ? { flowers: tinted(farFlowerGeometry(), material('flower', true)) }
        : {}),
    },
  };
}

/** As faixas de longe usam a mesma lâmina da grama perto; o shader só a alarga pelo eixo. */
const FAR_BLADE_THICK = 1;

/** Lâminas ainda mais finas e mais baixas para a grama vista de perto. */
const CLOSE_LOOK = {
  WIDEN: 0.86,
  HEIGHT: 0.72,
  FADE_IN_M: 6,
  FADE_OUT_M: 2,
} as const;

/** Achata a malha no eixo vertical: a mesma touceira serve para grama mais baixa. */
/** Forro bem baixinho (4 a 11 cm) e fino que tampa o chão entre as lâminas, só com o zoom perto. */
const CLOSE_MAT = { BLADES: 5, WIDEN: 0.6, HEIGHT: 0.3 } as const;

function lowered<T extends PlantGeometry>(geometry: T, share: number): T {
  geometry.positions.forEach((value, index) => {
    if (index % 3 === 1) geometry.positions[index] = value * share;
  });
  return geometry;
}

function closeRing(scene: Scene, close: GrassProfile): GrassRing {
  const edge = close.radiusM - CLOSE_LOOK.FADE_IN_M;
  const material = createGrassMaterial(scene, {
    name: 'world-grass-close',
    fade: [-2, -1, edge, close.radiusM - CLOSE_LOOK.FADE_OUT_M],
    edgeBlend: false,
    flowerKit: false,
    bladeWidthM: averageBladeWidthM(CLOSE_LOOK.WIDEN),
  });
  const fine = bladeClumpGeometry(close.blades, CLOSE_LOOK.WIDEN, 2);
  const mat = bladeClumpGeometry(CLOSE_MAT.BLADES, CLOSE_MAT.WIDEN, 1);
  return {
    name: 'close',
    ringIndex: 0,
    profile: close,
    innerM: 0,
    kits: {
      grass: bladed(lowered(fine, CLOSE_LOOK.HEIGHT), material, 2),
      lawnMat: bladed(lowered(mat, CLOSE_MAT.HEIGHT), material),
    },
  };
}

function nearRing(scene: Scene, near: GrassProfile): GrassRing {
  const fade: Fade = [-2, -1, near.radiusM - GROUND_COVER_RULES.CROSSFADE_M, near.radiusM];
  const nearGrass = createGrassMaterial(scene, {
    name: 'world-grass-field',
    fade,
    edgeBlend: false,
    flowerKit: false,
  });
  const coarseGrass = createGrassMaterial(scene, {
    name: 'world-grass-coarse',
    fade,
    edgeBlend: false,
    flowerKit: false,
    bladeWidthM: averageBladeWidthM(),
  });
  const weedsReach = near.radiusM * WEEDS_REACH_SHARE;
  const groundWeeds = createGrassMaterial(scene, {
    name: 'world-ground-weeds',
    fade: [-2, -1, weedsReach - WEEDS_FADE_M, weedsReach],
    edgeBlend: false,
    flowerKit: false,
    stiff: true,
  });
  const flowers = createGrassMaterial(scene, {
    name: 'world-flower-kit',
    fade,
    edgeBlend: false,
    flowerKit: true,
  });
  return {
    name: 'near',
    ringIndex: 0,
    profile: near,
    innerM: 0,
    kits: {
      grass: bladed(bladeClumpGeometry(near.blades, 1, 2, 1.24), coarseGrass, 2),
      turf: bladed(lowTurfGeometry(Math.max(6, Math.round(near.blades * 0.65)), 1), nearGrass),
      lawnMat: bladed(lowTurfGeometry(8, 1), groundWeeds),
      seedGrass: tinted(seedGrassGeometry(), nearGrass),
      shafts: {
        data: toVertexData(lightShaftGeometry(WORLD_LIGHTING.KEY_DIRECTION)),
        material: createLightShaftMaterial(scene),
        tinted: false,
        topPadM: 10,
      },
    },
    speciesFlowerKits: FLOWER_SPECIES.map((species) => tinted(flowerKitGeometry(species), flowers)),
  };
}

/** No Ultra com detalhe máximo a grama usa o perfil ultra; Lite e Equilibrado usam o seu. */
export function createGrassRings(scene: Scene, deviceTier: HardwareTier): readonly GrassRing[] {
  const tier: HardwareTier = worldFullDetailFor(deviceTier) ? 'ultra' : deviceTier;
  const near = GRASS_PROFILES[tier];
  const far = FAR_GRASS_PROFILES[tier];
  const close = CLOSE_GRASS_PROFILES[tier];
  return [
    nearRing(scene, near),
    outerRing(scene, ['far', 1, far, near]),
    outerRing(scene, ['horizon', 2, HORIZON_GRASS_PROFILES[tier], far]),
    closeRing(scene, close),
  ];
}

export interface WantedTile {
  readonly key: string;
  readonly tile: TileKey;
  readonly distance: number;
}

export function tilesAround(x: number, z: number, radiusM: number, tileM: number): WantedTile[] {
  const tiles: WantedTile[] = [];
  const first = (value: number) => Math.floor((value - radiusM) / tileM);
  const last = (value: number) => Math.floor((value + radiusM) / tileM);
  for (let tx = first(x); tx <= last(x); tx += 1) {
    for (let tz = first(z); tz <= last(z); tz += 1) {
      const distance = Math.hypot((tx + 0.5) * tileM - x, (tz + 0.5) * tileM - z);
      if (distance <= radiusM + tileM) {
        tiles.push({ key: `${tx},${tz}`, tile: { tx, tz }, distance });
      }
    }
  }
  return tiles.sort((a, b) => a.distance - b.distance);
}

export function wantedTiles(
  ring: GrassRing,
  x: number,
  z: number,
  cornerShare: number,
): WantedTile[] {
  const { tileM } = ring.profile.grid;
  const reach = tileM * cornerShare;
  return tilesAround(x, z, ring.profile.radiusM, tileM)
    .filter((entry) => entry.distance + reach >= ring.innerM)
    .map((entry) => ({ ...entry, key: `${ring.name}:${entry.key}` }));
}

/**
 * O ladrilho estaria na lista de `wantedTiles(ring, x, z, cornerShare)`? Mesma conta, sem montar a
 * lista: serve para pedir aos workers só os ladrilhos que entraram desde a última varredura.
 */
export function isWantedTile(
  ring: GrassRing,
  tile: TileKey,
  x: number,
  z: number,
  cornerShare: number,
): boolean {
  const { tileM } = ring.profile.grid;
  const radiusM = ring.profile.radiusM;
  if (tile.tx < Math.floor((x - radiusM) / tileM) || tile.tx > Math.floor((x + radiusM) / tileM)) {
    return false;
  }
  if (tile.tz < Math.floor((z - radiusM) / tileM) || tile.tz > Math.floor((z + radiusM) / tileM)) {
    return false;
  }
  const distance = Math.hypot((tile.tx + 0.5) * tileM - x, (tile.tz + 0.5) * tileM - z);
  return distance <= radiusM + tileM && distance + tileM * cornerShare >= ring.innerM;
}

export function sectorKeyFor(ringName: GrassRingName, tile: TileKey, sectorTiles: number): string {
  return `${ringName}:${Math.floor(tile.tx / sectorTiles)},${Math.floor(tile.tz / sectorTiles)}`;
}
