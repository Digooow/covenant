import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import { GRASS_PROFILES, GROUND_COVER_RULES } from './world-ground-cover.model';
import {
  type PlantGeometry,
  fernGeometry,
  flowerGeometry,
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
import { createGrassMaterial, createLightShaftMaterial } from './world-grass.material';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

export const GRASS_STREAMING = {
  BUILDS_PER_FRAME: 1,
} as const;

type LayerName = keyof TileScatter;

interface LayerKit {
  readonly data: VertexData;
  readonly material: Material;
  readonly tinted: boolean;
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

function toVertexData(geometry: PlantGeometry): VertexData {
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.indices = geometry.indices;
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

export function tilesAround(x: number, z: number, radiusM: number): WantedTile[] {
  const size = GROUND_COVER_RULES.TILE_M;
  const tiles: WantedTile[] = [];
  const first = (value: number) => Math.floor((value - radiusM) / size);
  const last = (value: number) => Math.floor((value + radiusM) / size);
  for (let tx = first(x); tx <= last(x); tx += 1) {
    for (let tz = first(z); tz <= last(z); tz += 1) {
      const distance = Math.hypot((tx + 0.5) * size - x, (tz + 0.5) * size - z);
      if (distance <= radiusM + size)
        tiles.push({ key: `${tx},${tz}`, tile: { tx, tz }, distance });
    }
  }
  return tiles.sort((a, b) => a.distance - b.distance);
}

function createLayerKits(scene: Scene, tier: HardwareTier): Readonly<Record<LayerName, LayerKit>> {
  const profile = GRASS_PROFILES[tier];
  const grassMaterial = createGrassMaterial(scene, profile.radiusM);
  const shaftMaterial = createLightShaftMaterial(scene);
  const tinted = (geometry: PlantGeometry): LayerKit => ({
    data: toVertexData(geometry),
    material: grassMaterial,
    tinted: true,
  });
  return {
    grass: tinted(grassClumpGeometry(profile.blades)),
    flowers: tinted(flowerGeometry()),
    ferns: tinted(fernGeometry()),
    shafts: {
      data: toVertexData(lightShaftGeometry(WORLD_LIGHTING.KEY_DIRECTION)),
      material: shaftMaterial,
      tinted: false,
    },
  };
}

export function createGrassField(
  scene: Scene,
  layout: WorldMapLayout,
  tier: HardwareTier,
): GrassField {
  const profile = GRASS_PROFILES[tier];
  const kits = createLayerKits(scene, tier);
  const layers = Object.keys(kits) as LayerName[];
  const tiles = new Map<string, readonly Mesh[]>();

  const buildTile = (key: string, tile: TileKey): readonly Mesh[] => {
    const scatter = scatterGrassTile(layout, tile, profile);
    return layers
      .filter((layer) => scatter[layer].count > 0)
      .map((layer) => layerMesh(scene, `world-${layer}-${key}`, kits[layer], scatter[layer]));
  };

  const dropTile = (key: string) => {
    for (const mesh of tiles.get(key) ?? []) mesh.dispose();
    tiles.delete(key);
  };

  return {
    update: (x, z) => {
      const wanted = tilesAround(x, z, profile.radiusM);
      const wantedKeys = new Set(wanted.map((entry) => entry.key));
      const missing = wanted.filter((entry) => !tiles.has(entry.key));
      for (const entry of missing.slice(0, GRASS_STREAMING.BUILDS_PER_FRAME)) {
        tiles.set(entry.key, buildTile(entry.key, entry.tile));
      }
      for (const key of tiles.keys()) if (!wantedKeys.has(key)) dropTile(key);
    },
    tileCount: () => tiles.size,
    dispose: () => {
      for (const key of tiles.keys()) dropTile(key);
      for (const material of new Set(layers.map((layer) => kits[layer].material))) {
        material.dispose();
      }
    },
  };
}
