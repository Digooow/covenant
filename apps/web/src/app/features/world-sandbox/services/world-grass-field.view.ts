import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import { type SpeciesGeometry, flowerKitGeometry } from './world-flower-geometry.model';
import {
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  GROUND_COVER_RULES,
  type GrassProfile,
  HORIZON_GRASS_PROFILES,
} from './world-ground-cover.model';
import {
  type PlantGeometry,
  fernGeometry,
  grassClumpGeometry,
  lightShaftGeometry,
} from './world-grass-geometry.model';
import {
  type InstanceBatch,
  MATRIX_FLOATS,
  TINT_FLOATS,
  type TileKey,
  type TileScatter,
  scatterGrassTile,
} from './world-grass-scatter.model';
import {
  type GrassMaterialOptions,
  createGrassMaterial,
  createLightShaftMaterial,
} from './world-grass.material';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

export const GRASS_STREAMING = {
  BUILDS_PER_FRAME: 2,
  CORNER_SHARE: 0.71,
} as const;

type LayerName = keyof TileScatter;
type RingName = 'near' | 'far' | 'horizon';

interface LayerKit {
  readonly data: VertexData;
  readonly material: Material;
  readonly tinted: boolean;
}

interface Ring {
  readonly name: RingName;
  readonly profile: GrassProfile;
  readonly kits: Partial<Record<LayerName, LayerKit>>;
  readonly innerM: number;
}

interface WantedTile {
  readonly key: string;
  readonly tile: TileKey;
  readonly distance: number;
}

export interface GrassField {
  readonly update: (x: number, z: number) => void;
  readonly tileCount: () => number;
  readonly dispose: () => void;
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

function layerMesh(scene: Scene, name: string, kit: LayerKit, batch: InstanceBatch): Mesh {
  const mesh = new Mesh(name, scene);
  kit.data.applyToMesh(mesh);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.material = kit.material;
  mesh.thinInstanceSetBuffer('matrix', batch.matrices, MATRIX_FLOATS, true);
  if (kit.tinted) mesh.thinInstanceSetBuffer('tint', batch.tints, TINT_FLOATS, true);
  return mesh;
}

export function tilesAround(x: number, z: number, radiusM: number, tileM: number): WantedTile[] {
  const tiles: WantedTile[] = [];
  const first = (value: number) => Math.floor((value - radiusM) / tileM);
  const last = (value: number) => Math.floor((value + radiusM) / tileM);
  for (let tx = first(x); tx <= last(x); tx += 1) {
    for (let tz = first(z); tz <= last(z); tz += 1) {
      const distance = Math.hypot((tx + 0.5) * tileM - x, (tz + 0.5) * tileM - z);
      if (distance <= radiusM + tileM)
        tiles.push({ key: `${tx},${tz}`, tile: { tx, tz }, distance });
    }
  }
  return tiles.sort((a, b) => a.distance - b.distance);
}

function grassMaterial(scene: Scene, options: GrassMaterialOptions): Material {
  return createGrassMaterial(scene, options);
}

type Fade = GrassMaterialOptions['fade'];

const tinted = (geometry: PlantGeometry, material: Material): LayerKit => ({
  data: toVertexData(geometry),
  material,
  tinted: true,
});

function outerRing(
  scene: Scene,
  [name, profile, inner]: readonly [RingName, GrassProfile, GrassProfile],
): Ring {
  const cross = GROUND_COVER_RULES.CROSSFADE_M;
  const fade: Fade = [inner.radiusM - cross, inner.radiusM, profile.radiusM * 0.7, profile.radiusM];
  const material = (kind: string, flowerKit: boolean) =>
    grassMaterial(scene, { name: `world-${kind}-${name}`, fade, edgeBlend: true, flowerKit });
  return {
    name,
    profile,
    innerM: inner.radiusM - cross,
    kits: {
      grass: tinted(grassClumpGeometry(profile.blades, profile.widen), material('grass', false)),
      flowers: tinted(flowerKitGeometry('florSilvestre'), material('flower', true)),
    },
  };
}

function nearRing(scene: Scene, near: GrassProfile): Ring {
  const fade: Fade = [-2, -1, near.radiusM - GROUND_COVER_RULES.CROSSFADE_M, near.radiusM];
  const nearGrass = grassMaterial(scene, {
    name: 'world-grass-field',
    fade,
    edgeBlend: false,
    flowerKit: false,
  });
  const flowers = grassMaterial(scene, {
    name: 'world-flower-kit',
    fade,
    edgeBlend: false,
    flowerKit: true,
  });
  return {
    name: 'near',
    profile: near,
    innerM: 0,
    kits: {
      grass: tinted(grassClumpGeometry(near.blades), nearGrass),
      flowers: tinted(flowerKitGeometry(), flowers),
      ferns: tinted(fernGeometry(), nearGrass),
      shafts: {
        data: toVertexData(lightShaftGeometry(WORLD_LIGHTING.KEY_DIRECTION)),
        material: createLightShaftMaterial(scene),
        tinted: false,
      },
    },
  };
}

function createRings(scene: Scene, tier: HardwareTier): readonly Ring[] {
  const near = GRASS_PROFILES[tier];
  const far = FAR_GRASS_PROFILES[tier];
  return [
    nearRing(scene, near),
    outerRing(scene, ['far', far, near]),
    outerRing(scene, ['horizon', HORIZON_GRASS_PROFILES[tier], far]),
  ];
}

function wantedTiles(ring: Ring, x: number, z: number): WantedTile[] {
  const { tileM } = ring.profile.grid;
  const reach = tileM * GRASS_STREAMING.CORNER_SHARE;
  return tilesAround(x, z, ring.profile.radiusM, tileM)
    .filter((entry) => entry.distance + reach >= ring.innerM)
    .map((entry) => ({ ...entry, key: `${ring.name}:${entry.key}` }));
}

export function createGrassField(
  scene: Scene,
  layout: WorldMapLayout,
  tier: HardwareTier,
): GrassField {
  const rings = createRings(scene, tier);
  const tiles = new Map<string, readonly Mesh[]>();

  const buildTile = (ring: Ring, entry: WantedTile): readonly Mesh[] => {
    const scatter = scatterGrassTile(layout, entry.tile, ring.profile);
    return (Object.keys(ring.kits) as LayerName[]).flatMap((layer) => {
      const kit = ring.kits[layer];
      if (!kit || scatter[layer].count === 0) return [];
      return [layerMesh(scene, `world-${layer}-${entry.key}`, kit, scatter[layer])];
    });
  };

  const dropTile = (key: string) => {
    for (const mesh of tiles.get(key) ?? []) mesh.dispose();
    tiles.delete(key);
  };

  return {
    update: (x, z) => {
      const wanted = rings.map((ring) => ({ ring, entries: wantedTiles(ring, x, z) }));
      const wantedKeys = new Set(wanted.flatMap(({ entries }) => entries.map((e) => e.key)));
      let budget: number = GRASS_STREAMING.BUILDS_PER_FRAME;
      for (const { ring, entries } of wanted) {
        for (const entry of entries) {
          if (budget === 0) break;
          if (tiles.has(entry.key)) continue;
          tiles.set(entry.key, buildTile(ring, entry));
          budget -= 1;
        }
      }
      for (const key of tiles.keys()) if (!wantedKeys.has(key)) dropTile(key);
    },
    tileCount: () => tiles.size,
    dispose: () => {
      for (const key of tiles.keys()) dropTile(key);
      const materials = rings.flatMap((ring) =>
        Object.values(ring.kits).map((kit) => kit.material),
      );
      for (const material of new Set(materials)) material.dispose();
    },
  };
}
