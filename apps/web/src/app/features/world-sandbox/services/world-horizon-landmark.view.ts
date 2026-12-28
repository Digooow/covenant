import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, type WorldVector3, sampleSurfaceHeight } from '@covenant/shared';
import { attachPlanetCurvature } from './world-curvature.model';

/**
 * Cidadela/torres brancas estilizadas no horizonte à frente do spawn (100% original do Covenant):
 * dá escala épica, profundidade e ponto de referência imediato na primeira tela sem pesar na GPU.
 */
const LANDMARK = {
  OFFSET_X_M: 92,
  OFFSET_Z_M: 520,
  BASE_SINK_M: 10,
  WALL_COLOR: 0xd8d3c8,
  TRIM_COLOR: 0xb2ab9c,
  ROOF_BLUE: 0x3b638f,
  ROOF_TERRA: 0x9b5a46,
  WINDOW_GLOW: 0xe6be72,
} as const;

interface TowerSpec {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly roofHeight: number;
  readonly roofBlue: boolean;
}

const TOWERS: readonly TowerSpec[] = [
  { name: 'keep', x: 0, z: 0, radius: 7.5, height: 32, roofHeight: 16, roofBlue: true },
  { name: 'spire-n', x: -13, z: -4, radius: 4.2, height: 24, roofHeight: 13, roofBlue: true },
  { name: 'spire-e', x: 12, z: 3, radius: 4.6, height: 27, roofHeight: 14, roofBlue: true },
  { name: 'spire-w', x: -22, z: 6, radius: 3.4, height: 18, roofHeight: 9, roofBlue: false },
  { name: 'gate', x: 6, z: -12, radius: 3.6, height: 15, roofHeight: 8, roofBlue: false },
  { name: 'watch', x: 22, z: -5, radius: 3.1, height: 20, roofHeight: 10, roofBlue: true },
];

const COTTAGES: readonly (readonly [number, number, number, number, number])[] = [
  [-26, -16, 7, 4.5, 5],
  [-17, -20, 6, 4, 4.5],
  [21, -18, 6.5, 4.2, 5],
  [29, -13, 5.5, 3.8, 4.5],
];

interface LandmarkMats {
  readonly wall: StandardMaterial;
  readonly trim: StandardMaterial;
  readonly roofBlue: StandardMaterial;
  readonly roofTerra: StandardMaterial;
  readonly window: StandardMaterial;
}

function landmarkMaterial(
  scene: Scene,
  name: string,
  hex: number,
  emissiveHex?: number,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromInts((hex >> 16) & 255, (hex >> 8) & 255, hex & 255);
  mat.specularColor = Color3.Black();
  if (emissiveHex !== undefined) {
    mat.emissiveColor = Color3.FromInts(
      (emissiveHex >> 16) & 255,
      (emissiveHex >> 8) & 255,
      emissiveHex & 255,
    );
  }
  attachPlanetCurvature(mat);
  mat.freeze();
  return mat;
}

function createLandmarkMats(scene: Scene): LandmarkMats {
  return {
    wall: landmarkMaterial(scene, 'world-landmark-wall', LANDMARK.WALL_COLOR),
    trim: landmarkMaterial(scene, 'world-landmark-trim', LANDMARK.TRIM_COLOR),
    roofBlue: landmarkMaterial(scene, 'world-landmark-roof-blue', LANDMARK.ROOF_BLUE),
    roofTerra: landmarkMaterial(scene, 'world-landmark-roof-terra', LANDMARK.ROOF_TERRA),
    window: landmarkMaterial(
      scene,
      'world-landmark-window',
      LANDMARK.WINDOW_GLOW,
      LANDMARK.WINDOW_GLOW,
    ),
  };
}

function addTowerParts(scene: Scene, mats: LandmarkMats, parts: Mesh[], spec: TowerSpec): void {
  const body = CreateCylinder(
    `world-landmark-${spec.name}`,
    {
      diameterTop: spec.radius * 1.9,
      diameterBottom: spec.radius * 2.15,
      height: spec.height,
      tessellation: 8,
    },
    scene,
  );
  body.position.set(spec.x, 10 + spec.height / 2, spec.z);
  body.material = mats.wall;
  parts.push(body);

  const roof = CreateCylinder(
    `world-landmark-${spec.name}-roof`,
    {
      diameterTop: 0.4,
      diameterBottom: spec.radius * 2.35,
      height: spec.roofHeight,
      tessellation: 8,
    },
    scene,
  );
  roof.position.set(spec.x, 10 + spec.height + spec.roofHeight / 2, spec.z);
  roof.material = spec.roofBlue ? mats.roofBlue : mats.roofTerra;
  parts.push(roof);

  const beacon = CreateBox(
    `world-landmark-${spec.name}-window`,
    { width: 0.7, height: 2.0, depth: spec.radius * 2.02 },
    scene,
  );
  beacon.position.set(spec.x, 10 + spec.height * 0.74, spec.z);
  beacon.material = mats.window;
  parts.push(beacon);
}

function addCottageParts(scene: Scene, mats: LandmarkMats, parts: Mesh[]): void {
  for (const [index, [cx, cz, w, h, d]] of COTTAGES.entries()) {
    const house = CreateBox(
      `world-landmark-cottage-${index}`,
      { width: w, height: h, depth: d },
      scene,
    );
    house.position.set(cx, 10 + h / 2, cz);
    house.material = mats.wall;
    parts.push(house);

    const roof = CreateCylinder(
      `world-landmark-cottage-roof-${index}`,
      { diameterTop: 0.4, diameterBottom: Math.max(w, d) * 1.28, height: 4, tessellation: 4 },
      scene,
    );
    roof.position.set(cx, 10 + h + 2, cz);
    roof.rotation.y = Math.PI / 4;
    roof.material = mats.roofTerra;
    parts.push(roof);
  }
}

function finalizePart(mesh: Mesh, parentX: number, parentY: number, parentZ: number): void {
  mesh.position.x += parentX;
  mesh.position.y += parentY;
  mesh.position.z += parentZ;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
}

export function buildHorizonLandmark(
  scene: Scene,
  layout: WorldMapLayout,
  origin: WorldVector3,
): IDisposable[] {
  const lx = origin.x + LANDMARK.OFFSET_X_M;
  const lz = origin.z + LANDMARK.OFFSET_Z_M;
  const groundY = Math.max(layout.waterLevelM, sampleSurfaceHeight(layout, { x: lx, z: lz }));
  const baseY = groundY - LANDMARK.BASE_SINK_M;
  const mats = createLandmarkMats(scene);
  const parts: Mesh[] = [];

  const plinth = CreateCylinder(
    'world-landmark-plinth',
    { diameterTop: 64, diameterBottom: 74, height: 14, tessellation: 10 },
    scene,
  );
  plinth.position.y = 7;
  plinth.material = mats.trim;
  parts.push(plinth);

  const curtain = CreateCylinder(
    'world-landmark-wall-ring',
    { diameterTop: 48, diameterBottom: 52, height: 9, tessellation: 10 },
    scene,
  );
  curtain.position.y = 14.5;
  curtain.material = mats.wall;
  parts.push(curtain);

  for (const spec of TOWERS) addTowerParts(scene, mats, parts, spec);
  addCottageParts(scene, mats, parts);
  for (const part of parts) finalizePart(part, lx, baseY, lz);

  return [
    {
      dispose: () => {
        for (const part of parts) if (!part.isDisposed()) part.dispose(false, false);
        for (const mat of Object.values(mats)) mat.dispose();
      },
    },
  ];
}
