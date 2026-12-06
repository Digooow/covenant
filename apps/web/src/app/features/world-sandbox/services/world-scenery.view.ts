import '@babylonjs/core/Meshes/instancedMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, sampleTerrainHeight } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import {
  type SceneryPlacement,
  generateBoundaryPosts,
  generateWorldScenery,
} from './world-scenery.model';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';

const TREE_SHAPE = {
  TRUNK_HEIGHT_M: 1.4,
  TRUNK_TOP_DIAMETER_M: 0.26,
  TRUNK_BOTTOM_DIAMETER_M: 0.38,
  TRUNK_SINK_M: 0.05,
  CROWN_HEIGHT_M: 2.4,
  CROWN_BASE_DIAMETER_M: 2,
  CROWN_OVERLAP_FACTOR: 0.8,
} as const;
const ROCK_SHAPE = {
  RADIUS_M: 0.7,
  SQUASH: 0.62,
  LIFT_FACTOR: 0.12,
} as const;
const BOUNDARY_STONE = { WIDTH_SCALE: 0.9, HEIGHT_SCALE: 0.75, LIFT_M: 0.2 } as const;
const PLAZA = {
  LIFT_M: 0.015,
  THICKNESS_M: 0.02,
  TESSELLATION: 40,
  OUTER_RADIUS_M: 3.4,
  INNER_RADIUS_M: 2.1,
} as const;
const SPECULAR_MATTE = 0x0d0d0d;

const SCENERY_COLORS = {
  TRUNK: 0x7c4a26,
  CROWN_DEEP: 0x2f7d32,
  CROWN_FRESH: 0x55a630,
  ROCK_GREY: 0x9aa3ad,
  ROCK_WARM: 0xb3a28c,
  PLAZA_OUTER: 0x9c8a66,
  PLAZA_INNER: 0xb5a17a,
} as const;

function flatMaterial(scene: Scene, name: string, hex: number): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color3FromHexInt(hex);
  material.specularColor = color3FromHexInt(SPECULAR_MATTE);
  return material;
}

function hiddenTemplate(mesh: Mesh, material: StandardMaterial): Mesh {
  mesh.material = material;
  mesh.isVisible = false;
  mesh.isPickable = false;
  return mesh;
}

interface SceneryTemplates {
  readonly trunk: Mesh;
  readonly crowns: readonly Mesh[];
  readonly rocks: readonly Mesh[];
}

function createTemplates(scene: Scene): SceneryTemplates {
  const trunk = CreateCylinder(
    'world-tree-trunk',
    {
      height: TREE_SHAPE.TRUNK_HEIGHT_M,
      diameterTop: TREE_SHAPE.TRUNK_TOP_DIAMETER_M,
      diameterBottom: TREE_SHAPE.TRUNK_BOTTOM_DIAMETER_M,
      tessellation: 8,
    },
    scene,
  );
  const crownMesh = (name: string) =>
    CreateCylinder(
      name,
      {
        height: TREE_SHAPE.CROWN_HEIGHT_M,
        diameterTop: 0,
        diameterBottom: TREE_SHAPE.CROWN_BASE_DIAMETER_M,
        tessellation: 9,
      },
      scene,
    );
  const rockMesh = (name: string) =>
    CreateIcoSphere(name, { radius: ROCK_SHAPE.RADIUS_M, subdivisions: 1 }, scene);
  return {
    trunk: hiddenTemplate(trunk, flatMaterial(scene, 'world-trunk-mat', SCENERY_COLORS.TRUNK)),
    crowns: [
      hiddenTemplate(
        crownMesh('world-crown-0'),
        flatMaterial(scene, 'world-crown-0-mat', SCENERY_COLORS.CROWN_DEEP),
      ),
      hiddenTemplate(
        crownMesh('world-crown-1'),
        flatMaterial(scene, 'world-crown-1-mat', SCENERY_COLORS.CROWN_FRESH),
      ),
    ],
    rocks: [
      hiddenTemplate(
        rockMesh('world-rock-0'),
        flatMaterial(scene, 'world-rock-0-mat', SCENERY_COLORS.ROCK_GREY),
      ),
      hiddenTemplate(
        rockMesh('world-rock-1'),
        flatMaterial(scene, 'world-rock-1-mat', SCENERY_COLORS.ROCK_WARM),
      ),
    ],
  };
}

function pick<T>(items: readonly T[], variant: number): T {
  const item = items[variant % items.length] ?? items[0];
  if (item === undefined) throw new Error('Catálogo de cenário vazio.');
  return item;
}

function placeTree(
  scene: Scene,
  templates: SceneryTemplates,
  tree: SceneryPlacement,
  index: number,
): PhysicsAggregate {
  const trunk = templates.trunk.createInstance(`world-tree-${index}-trunk`);
  trunk.scaling.setAll(tree.scale);
  const trunkCenterY = (TREE_SHAPE.TRUNK_HEIGHT_M * tree.scale) / 2 - TREE_SHAPE.TRUNK_SINK_M;
  trunk.position.set(tree.x, tree.y + trunkCenterY, tree.z);
  const crown = pick(templates.crowns, tree.variant).createInstance(`world-tree-${index}-crown`);
  crown.scaling.setAll(tree.scale);
  crown.rotation.y = tree.yawRad;
  crown.position.set(
    tree.x,
    tree.y +
      (TREE_SHAPE.TRUNK_HEIGHT_M * TREE_SHAPE.CROWN_OVERLAP_FACTOR +
        TREE_SHAPE.CROWN_HEIGHT_M / 2) *
        tree.scale,
    tree.z,
  );
  return new PhysicsAggregate(trunk, PhysicsShapeType.CYLINDER, WORLD_STATIC_BODY, scene);
}

function placeRock(
  scene: Scene,
  templates: SceneryTemplates,
  rock: SceneryPlacement,
  index: number,
): PhysicsAggregate {
  const mesh = pick(templates.rocks, rock.variant).createInstance(`world-rock-${index}`);
  mesh.scaling.set(rock.scale, rock.scale * ROCK_SHAPE.SQUASH, rock.scale);
  mesh.rotation.y = rock.yawRad;
  mesh.position.set(rock.x, rock.y + ROCK_SHAPE.LIFT_FACTOR * rock.scale, rock.z);
  return new PhysicsAggregate(mesh, PhysicsShapeType.SPHERE, WORLD_STATIC_BODY, scene);
}

function placeBoundaryStones(templates: SceneryTemplates, layout: WorldMapLayout): void {
  generateBoundaryPosts(layout).forEach((post, index) => {
    const stone = pick(templates.rocks, index).createInstance(`world-boundary-stone-${index}`);
    stone.scaling.set(
      BOUNDARY_STONE.WIDTH_SCALE,
      BOUNDARY_STONE.HEIGHT_SCALE,
      BOUNDARY_STONE.WIDTH_SCALE,
    );
    stone.rotation.y = post.yawRad;
    const ground = Math.max(layout.waterLevelM, sampleTerrainHeight(layout, post.x, post.z));
    stone.position.set(post.x, ground + BOUNDARY_STONE.LIFT_M, post.z);
  });
}

function createSpawnPlaza(scene: Scene, layout: WorldMapLayout): void {
  const rings: readonly (readonly [string, number, number])[] = [
    ['outer', PLAZA.OUTER_RADIUS_M, SCENERY_COLORS.PLAZA_OUTER],
    ['inner', PLAZA.INNER_RADIUS_M, SCENERY_COLORS.PLAZA_INNER],
  ];
  rings.forEach(([name, radius, color], index) => {
    const disc = CreateCylinder(
      `world-plaza-${name}`,
      { height: PLAZA.THICKNESS_M, diameter: radius * 2, tessellation: PLAZA.TESSELLATION },
      scene,
    );
    disc.position.set(layout.spawn.x, layout.spawn.y + PLAZA.LIFT_M * (index + 1), layout.spawn.z);
    disc.material = flatMaterial(scene, `world-plaza-${name}-mat`, color);
    disc.isPickable = false;
  });
}

export function buildWorldScenery(scene: Scene, layout: WorldMapLayout): PhysicsAggregate[] {
  const templates = createTemplates(scene);
  createSpawnPlaza(scene, layout);
  placeBoundaryStones(templates, layout);
  return generateWorldScenery(layout).map((placement, index) =>
    placement.kind === 'tree'
      ? placeTree(scene, templates, placement, index)
      : placeRock(scene, templates, placement, index),
  );
}
