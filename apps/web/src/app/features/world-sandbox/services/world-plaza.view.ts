import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout, WorldVector3 } from '@covenant/shared';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { attachPlanetCurvature } from './world-curvature.model';
import { readNumberArray, toNum3 } from './world-data-tuple.util';
import { buildHorizonLandmark } from './world-horizon-landmark.view';
import plazaData from './world-plaza.data.json';
import { WORLD_STATIC_BODY } from './world-scenery-colliders';
import { type ShadowCaster, type ShadowRemover, flatMaterial } from './world-scenery.view';

type StepSpec = readonly [
  name: string,
  size: readonly [number, number, number],
  offset: readonly [number, number, number],
  color: number,
];

function toStepSpec(entry: readonly unknown[]): StepSpec {
  return [
    typeof entry[0] === 'string' ? entry[0] : '',
    toNum3(readNumberArray(entry[1])),
    toNum3(readNumberArray(entry[2])),
    typeof entry[3] === 'number' ? entry[3] : 0,
  ];
}

function toPlazaRing(entry: readonly unknown[]): readonly [string, number, number] {
  return [
    typeof entry[0] === 'string' ? entry[0] : '',
    typeof entry[1] === 'number' ? entry[1] : 0,
    typeof entry[2] === 'number' ? entry[2] : 0,
  ];
}

function toLanternSpec(
  entry: readonly unknown[],
): readonly [string, readonly [number, number, number]] {
  return [typeof entry[0] === 'string' ? entry[0] : '', toNum3(readNumberArray(entry[1]))];
}

const PLAZA_DISC = plazaData.disc;
const PLAZA_RINGS = plazaData.rings.map((entry) => toPlazaRing(entry));
const STEPS = plazaData.steps.map((entry) => toStepSpec(entry));
const LANTERNS = plazaData.lanterns.map((entry) => toLanternSpec(entry));

const STONE_BASE_COLOR = 0x5c5850;
const IRON_COLOR = 0x2c2b2f;
const CRYSTAL_GLOW_COLOR = 0xffcb66;

function stoneTexturedMaterial(
  scene: Scene,
  name: string,
  hex: number,
  tileScale: number,
): StandardMaterial {
  ensureSelfHostedKtx2();
  const mat = flatMaterial(scene, name, hex);
  const tex = new Texture('/assets/game/textures/terrain/tex_terreno_chao-pedras.ktx2', scene);
  tex.uScale = tileScale;
  tex.vScale = tileScale;
  mat.diffuseTexture = tex;
  mat.specularColor = Color3.Black();
  return mat;
}

function createPlazaDiscs(scene: Scene, origin: WorldVector3): IDisposable[] {
  return PLAZA_RINGS.map(([name, radius, color], index) => {
    const disc = CreateCylinder(
      `world-plaza-${name}`,
      {
        height: PLAZA_DISC.thicknessM,
        diameter: radius * 2,
        tessellation: PLAZA_DISC.tessellation,
      },
      scene,
    );
    disc.position.set(origin.x, origin.y + PLAZA_DISC.liftM * (index + 1), origin.z);
    disc.material = stoneTexturedMaterial(scene, `world-plaza-${name}-mat`, color, radius * 0.55);
    disc.isPickable = false;
    disc.receiveShadows = true;
    disc.freezeWorldMatrix();
    disc.doNotSyncBoundingInfo = true;
    disc.geometry?.clearCachedData();
    return { dispose: () => disc.dispose(false, true) };
  });
}

function createStoneSteps(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
  removeShadow?: ShadowRemover,
): IDisposable[] {
  return STEPS.flatMap(([name, size, offset, color]) => {
    const [width, height, depth] = size;
    const mesh = CreateBox(`world-${name}`, { width, height, depth }, scene);
    mesh.position.set(origin.x + offset[0], origin.y + offset[1], origin.z + offset[2]);
    mesh.material = stoneTexturedMaterial(scene, `world-${name}-mat`, color, 1.4);
    mesh.freezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = true;
    const body = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, WORLD_STATIC_BODY, scene);
    mesh.geometry?.clearCachedData();
    cast(mesh);
    mesh.receiveShadows = true;
    return [
      body,
      {
        dispose: () => {
          removeShadow?.(mesh);
          mesh.dispose(false, true);
        },
      },
    ];
  });
}

function createCrystalMaterial(scene: Scene): StandardMaterial {
  const mat = new StandardMaterial('world-plaza-lantern-crystal-mat', scene);
  mat.diffuseColor = Color3.FromInts(255, 220, 140);
  mat.emissiveColor = Color3.FromInts(
    (CRYSTAL_GLOW_COLOR >> 16) & 255,
    (CRYSTAL_GLOW_COLOR >> 8) & 255,
    CRYSTAL_GLOW_COLOR & 255,
  );
  mat.specularColor = Color3.Black();
  attachPlanetCurvature(mat);
  mat.freeze();
  return mat;
}

interface LanternMats {
  readonly base: StandardMaterial;
  readonly iron: StandardMaterial;
  readonly crystal: StandardMaterial;
}

function createOneLantern(
  scene: Scene,
  origin: WorldVector3,
  [name, [ox, oy, oz]]: readonly [string, readonly [number, number, number]],
  mats: LanternMats,
  [cast, removeShadow]: readonly [ShadowCaster, ShadowRemover | undefined],
): IDisposable[] {
  const [px, py, pz] = [origin.x + ox, origin.y + oy, origin.z + oz];
  const plinth = CreateCylinder(
    `world-${name}-base`,
    { diameterTop: 0.24, diameterBottom: 0.36, height: 0.55, tessellation: 8 },
    scene,
  );
  plinth.position.set(px, py + 0.275, pz);
  plinth.material = mats.base;
  plinth.freezeWorldMatrix();
  plinth.doNotSyncBoundingInfo = true;
  const body = new PhysicsAggregate(plinth, PhysicsShapeType.BOX, WORLD_STATIC_BODY, scene);
  plinth.geometry?.clearCachedData();
  cast(plinth);
  plinth.receiveShadows = true;
  const pole = CreateCylinder(
    `world-${name}-pole`,
    { diameterTop: 0.08, diameterBottom: 0.1, height: 1.35, tessellation: 8 },
    scene,
  );
  pole.position.set(px, py + 1.22, pz);
  pole.material = mats.iron;
  pole.isPickable = false;
  pole.freezeWorldMatrix();
  pole.doNotSyncBoundingInfo = true;
  const crystal = CreateCylinder(
    `world-${name}-crystal`,
    { diameterTop: 0.16, diameterBottom: 0.18, height: 0.26, tessellation: 6 },
    scene,
  );
  crystal.position.set(px, py + 1.98, pz);
  crystal.material = mats.crystal;
  crystal.isPickable = false;
  crystal.freezeWorldMatrix();
  crystal.doNotSyncBoundingInfo = true;
  const cap = CreateCylinder(
    `world-${name}-cap`,
    { diameterTop: 0.04, diameterBottom: 0.36, height: 0.18, tessellation: 6 },
    scene,
  );
  cap.position.set(px, py + 2.18, pz);
  cap.material = mats.iron;
  cap.isPickable = false;
  cap.freezeWorldMatrix();
  cap.doNotSyncBoundingInfo = true;
  return [
    body,
    {
      dispose: () => {
        removeShadow?.(plinth);
        for (const part of [plinth, pole, crystal, cap]) part.dispose(false, false);
      },
    },
  ];
}

function createStoneLanterns(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
  removeShadow?: ShadowRemover,
): IDisposable[] {
  const mats: LanternMats = {
    base: flatMaterial(scene, 'world-plaza-pillar-mat', STONE_BASE_COLOR),
    iron: flatMaterial(scene, 'world-plaza-iron-mat', IRON_COLOR),
    crystal: createCrystalMaterial(scene),
  };
  const disposables = LANTERNS.flatMap((spec) =>
    createOneLantern(scene, origin, spec, mats, [cast, removeShadow]),
  );
  disposables.push({
    dispose: () => {
      for (const mat of Object.values(mats)) mat.dispose();
    },
  });
  return disposables;
}

export function buildSpawnPlaza(
  scene: Scene,
  origin: WorldVector3,
  cast: ShadowCaster,
  removeShadow?: ShadowRemover,
  layout?: WorldMapLayout,
): IDisposable[] {
  return [
    ...createPlazaDiscs(scene, origin),
    ...createStoneSteps(scene, origin, cast, removeShadow),
    ...createStoneLanterns(scene, origin, cast, removeShadow),
    ...(layout ? buildHorizonLandmark(scene, layout, origin) : []),
  ];
}
