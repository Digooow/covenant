import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Scene } from '@babylonjs/core/scene';
import { toNum3 } from './world-data-tuple.util';
import skyData from './world-sky.data.json';

type Rgb = readonly [number, number, number];
export const WORLD_SKY_COLORS: Record<'HORIZON' | 'ZENITH' | 'NADIR', Rgb> = {
  HORIZON: toNum3(skyData.colors.HORIZON),
  ZENITH: toNum3(skyData.colors.ZENITH),
  NADIR: toNum3(skyData.colors.NADIR),
};
export const WORLD_SKY_RULES = skyData.rules;

function blend(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function skyColorAt(elevation: number): Rgb {
  const clamped = Math.max(-1, Math.min(1, elevation));
  if (clamped < 0) return blend(WORLD_SKY_COLORS.HORIZON, WORLD_SKY_COLORS.NADIR, -clamped);
  return blend(
    WORLD_SKY_COLORS.HORIZON,
    WORLD_SKY_COLORS.ZENITH,
    clamped ** WORLD_SKY_RULES.ZENITH_CURVE,
  );
}

function paintDome(dome: Mesh, diameterM: number): void {
  const positions = dome.getVerticesData(VertexBuffer.PositionKind) ?? [];
  const radius = diameterM / 2;
  const colors: number[] = [];
  for (let index = 1; index < positions.length; index += 3) {
    colors.push(...skyColorAt((positions[index] ?? 0) / radius), 1);
  }
  dome.setVerticesData(VertexBuffer.ColorKind, colors);
}

function createSkyMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('world-sky-mat', scene);
  material.disableLighting = true;
  material.emissiveColor = Color3.White();
  material.backFaceCulling = false;
  material.fogEnabled = false;
  return material;
}

export interface WorldSkyRange {
  readonly fogStartM: number;
  readonly fogEndM: number;
  readonly domeDiameterM: number;
}

const DEFAULT_SKY_RANGE: WorldSkyRange = {
  fogStartM: WORLD_SKY_RULES.FOG_START_M,
  fogEndM: WORLD_SKY_RULES.FOG_END_M,
  domeDiameterM: WORLD_SKY_RULES.DOME_DIAMETER_M,
};

export function applyWorldSky(scene: Scene, range: WorldSkyRange = DEFAULT_SKY_RANGE): Mesh {
  const [r, g, b] = WORLD_SKY_COLORS.HORIZON;
  scene.clearColor = new Color4(r, g, b, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(r, g, b);
  scene.fogStart = range.fogStartM;
  scene.fogEnd = range.fogEndM;
  const dome = CreateSphere(
    'world-sky',
    {
      diameter: range.domeDiameterM,
      segments: WORLD_SKY_RULES.SEGMENTS,
      sideOrientation: Mesh.BACKSIDE,
    },
    scene,
  );
  paintDome(dome, range.domeDiameterM);
  dome.material = createSkyMaterial(scene);
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.applyFog = false;
  return dome;
}
