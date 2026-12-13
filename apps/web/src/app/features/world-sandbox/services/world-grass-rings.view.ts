import type { Material } from '@babylonjs/core/Materials/material';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import {
  FLOWER_SPECIES,
  type SpeciesGeometry,
  flowerKitGeometry,
} from './world-flower-geometry.model';
import type { GrassRingName } from './world-gen.protocol';
import {
  type PlantGeometry,
  fernGeometry,
  grassClumpGeometry,
  lightShaftGeometry,
  lowTurfGeometry,
} from './world-grass-geometry.model';
import { type TileKey, type TileScatter } from './world-grass-scatter.model';
import {
  type GrassMaterialOptions,
  createGrassMaterial,
  createLightShaftMaterial,
} from './world-grass.material';
import {
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  GROUND_COVER_RULES,
  type GrassProfile,
  HORIZON_GRASS_PROFILES,
} from './world-ground-cover.model';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

export type LayerName = keyof TileScatter;

export interface LayerKit {
  readonly data: VertexData;
  readonly material: Material;
  readonly tinted: boolean;
  readonly topPadM: number;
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
}

function toVertexData(geometry: PlantGeometry | SpeciesGeometry): VertexData {
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.indices = geometry.indices;
  if ('species' in geometry) data.uvs2 = geometry.species.flatMap((id) => [id, 0]);
  return data;
}

type Fade = GrassMaterialOptions['fade'];

const tinted = (geometry: PlantGeometry | SpeciesGeometry, material: Material): LayerKit => ({
  data: toVertexData(geometry),
  material,
  tinted: true,
  topPadM: 1.8,
});

function outerRing(
  scene: Scene,
  [name, ringIndex, profile, inner]: readonly [GrassRingName, number, GrassProfile, GrassProfile],
): GrassRing {
  const cross = GROUND_COVER_RULES.CROSSFADE_M;
  const fade: Fade = [inner.radiusM - cross, inner.radiusM, profile.radiusM * 0.7, profile.radiusM];
  const material = (kind: string, flowerKit: boolean) =>
    createGrassMaterial(scene, { name: `world-${kind}-${name}`, fade, edgeBlend: true, flowerKit });
  return {
    name,
    ringIndex,
    profile,
    innerM: inner.radiusM - cross,
    kits: {
      grass: tinted(grassClumpGeometry(profile.blades, profile.widen, 1), material('grass', false)),
      ...(ringIndex === 1
        ? {
            turf: tinted(
              lowTurfGeometry(Math.max(5, profile.blades), profile.widen),
              material('turf', false),
            ),
          }
        : {}),
      flowers: tinted(flowerKitGeometry('florSilvestre'), material('flower', true)),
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
      grass: tinted(grassClumpGeometry(near.blades, 1, 2), nearGrass),
      turf: tinted(lowTurfGeometry(Math.max(8, Math.round(near.blades * 0.75)), 1), nearGrass),
      ferns: tinted(fernGeometry(), nearGrass),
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

export function createGrassRings(scene: Scene, tier: HardwareTier): readonly GrassRing[] {
  const near = GRASS_PROFILES[tier];
  const far = FAR_GRASS_PROFILES[tier];
  return [
    nearRing(scene, near),
    outerRing(scene, ['far', 1, far, near]),
    outerRing(scene, ['horizon', 2, HORIZON_GRASS_PROFILES[tier], far]),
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

export function sectorKeyFor(ringName: GrassRingName, tile: TileKey, sectorTiles: number): string {
  return `${ringName}:${Math.floor(tile.tx / sectorTiles)},${Math.floor(tile.tz / sectorTiles)}`;
}
