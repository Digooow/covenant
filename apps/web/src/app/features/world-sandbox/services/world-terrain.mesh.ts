import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, sampleTerrainHeight } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { generateBoundaryPosts } from './world-scenery.model';

const TERRAIN_SIZE_M = 168;
const TERRAIN_SUBDIVISIONS = 112;
const WATER_SIZE_M = 520;
const BOUNDARY_WALL_HEIGHT_M = 6;
const BOUNDARY_WALL_THICKNESS_M = 0.6;
const SAND_BAND_M = 0.55;
const BEACH_WIDTH_M = 4;
const BEACH_MAX_HEIGHT_M = 0.6;
const HILL_TINT_HEIGHT_M = 2.2;
export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;
const WATER_STYLE = { SPECULAR_POWER: 48, ALPHA: 0.88 } as const;

const TERRAIN_COLORS = {
  SAND: 0xe7cf8e,
  MEADOW: 0x4d9a2a,
  HILL: 0x3f7f24,
  WATER: 0x2f8fd0,
  WATER_GLINT: 0x9ad7ff,
  MATTE: 0x111111,
} as const;

function isBeach(layout: WorldMapLayout, height: number, radius: number): boolean {
  if (height < layout.waterLevelM + SAND_BAND_M) return true;
  return radius > layout.shoreStartM - BEACH_WIDTH_M && height < BEACH_MAX_HEIGHT_M;
}

function terrainColorFor(layout: WorldMapLayout, height: number, radius: number): Color3 {
  const meadow = color3FromHexInt(TERRAIN_COLORS.MEADOW);
  if (isBeach(layout, height, radius)) {
    return color3FromHexInt(TERRAIN_COLORS.SAND);
  }
  const hillMix = Math.min(1, Math.max(0, height / HILL_TINT_HEIGHT_M));
  return Color3.Lerp(meadow, color3FromHexInt(TERRAIN_COLORS.HILL), hillMix);
}

function shapeTerrain(ground: Mesh, layout: WorldMapLayout): void {
  const positions = ground.getVerticesData(VertexBuffer.PositionKind);
  const indices = ground.getIndices();
  if (!positions || !indices) return;
  const colors: number[] = [];
  for (let offset = 0; offset < positions.length; offset += 3) {
    const x = positions[offset] ?? 0;
    const z = positions[offset + 2] ?? 0;
    const height = sampleTerrainHeight(layout, x, z);
    positions[offset + 1] = height;
    const color = terrainColorFor(layout, height, Math.hypot(x, z));
    colors.push(color.r, color.g, color.b, 1);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  ground.updateVerticesData(VertexBuffer.PositionKind, positions);
  ground.updateVerticesData(VertexBuffer.NormalKind, normals);
  ground.setVerticesData(VertexBuffer.ColorKind, colors);
  ground.refreshBoundingInfo();
}

function createTerrainGround(scene: Scene, layout: WorldMapLayout): Mesh {
  const ground = CreateGround(
    'world-ground',
    {
      width: TERRAIN_SIZE_M,
      height: TERRAIN_SIZE_M,
      subdivisions: TERRAIN_SUBDIVISIONS,
      updatable: true,
    },
    scene,
  );
  shapeTerrain(ground, layout);
  const material = new StandardMaterial('world-ground-mat', scene);
  material.diffuseColor = Color3.White();
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.MATTE);
  ground.material = material;
  return ground;
}

function createWater(scene: Scene, layout: WorldMapLayout): Mesh {
  const water = CreateGround(
    'world-water',
    { width: WATER_SIZE_M, height: WATER_SIZE_M, subdivisions: 1 },
    scene,
  );
  water.position.y = layout.waterLevelM;
  const material = new StandardMaterial('world-water-mat', scene);
  material.diffuseColor = color3FromHexInt(TERRAIN_COLORS.WATER);
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.WATER_GLINT);
  material.specularPower = WATER_STYLE.SPECULAR_POWER;
  material.alpha = WATER_STYLE.ALPHA;
  water.material = material;
  water.isPickable = false;
  return water;
}

function createBoundaryWalls(scene: Scene, layout: WorldMapLayout): PhysicsAggregate[] {
  return generateBoundaryPosts(layout).map((post, index) => {
    const wall = CreateBox(
      `world-boundary-${index}`,
      { width: BOUNDARY_WALL_THICKNESS_M, height: BOUNDARY_WALL_HEIGHT_M, depth: post.lengthM },
      scene,
    );
    wall.position.set(post.x, BOUNDARY_WALL_HEIGHT_M / 2 - 1, post.z);
    wall.rotation.y = post.yawRad;
    wall.isVisible = false;
    wall.isPickable = false;
    return new PhysicsAggregate(wall, PhysicsShapeType.BOX, WORLD_STATIC_BODY, scene);
  });
}

export function buildWorldTerrain(scene: Scene, layout: WorldMapLayout): PhysicsAggregate[] {
  const ground = createTerrainGround(scene, layout);
  createWater(scene, layout);
  return [
    new PhysicsAggregate(ground, PhysicsShapeType.MESH, WORLD_STATIC_BODY, scene),
    ...createBoundaryWalls(scene, layout),
  ];
}
