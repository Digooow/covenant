import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { FresnelParameters } from '@babylonjs/core/Materials/fresnelParameters';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout } from '@covenant/shared';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { attachPlanetCurvature, curvatureDropAt } from './world-curvature.model';

export const WORLD_STATIC_BODY = { mass: 0, friction: 0.8, restitution: 0 } as const;

const WATER_MIN_SIZE_M = 420;
const WATER_DEFAULT_SUBDIVISIONS = 64;
const WATER_BOUNDS_PAD_Y_M = 5;
/**
 * Distância máxima entre vértices da água. A curvatura do planeta é aplicada por vértice; entre
 * vértices a água vira uma corda reta, que fica abaixo da curva em lado²/(8·raio). Com lado de
 * ~580 m (água de 47 km com 80 divisões) a água descia ~0,7 m e o fundo do mar raso (até 0,75 m)
 * aparecia por cima, em discos. Com 120 m a água fica a menos de 3 cm da curva.
 */
const WATER_MAX_CELL_M = 120;
const WATER_MAX_SUBDIVISIONS = 512;

/** Divisões da água: as do aparelho, ou mais quando a água é grande, para não descolar da curva. */
export function waterSubdivisionsFor(sizeM: number, tierSubdivisions: number): number {
  const needed = Math.ceil(sizeM / WATER_MAX_CELL_M);
  return Math.min(WATER_MAX_SUBDIVISIONS, Math.max(tierSubdivisions, needed));
}
const WATER_STYLE = {
  SPECULAR_POWER: 48,
  ALPHA: 0.82,
  /** Reflexo do céu pelo ângulo (doc 37 §3, fase C): forte rente ao horizonte, fraco olhando para baixo. */
  SKY_FRESNEL_BIAS: 0.04,
  SKY_FRESNEL_POWER: 2.2,
  SKY_REFLECTION_SHARE: 0.9,
} as const;

const WATER_MATERIAL_NAME = 'world-water-mat';

const TERRAIN_COLORS = {
  WATER: 0x1f8197,
  WATER_GLINT: 0x9ad7ff,
} as const;

const DEFAULT_WATER_SKY: readonly [number, number, number] = [0.7, 0.79, 0.89];

function skyReflection(water: StandardMaterial, sky: readonly [number, number, number]): void {
  const share = WATER_STYLE.SKY_REFLECTION_SHARE;
  const fresnel = water.emissiveFresnelParameters;
  if (!fresnel) return;
  fresnel.leftColor.set(sky[0] * share, sky[1] * share, sky[2] * share);
}

/** Pinta o reflexo da água rente ao horizonte com a cor da névoa (a mesma do céu ali). */
export function tintWaterHorizon(scene: Scene, sky: readonly [number, number, number]): void {
  const water = scene.getMaterialByName(WATER_MATERIAL_NAME);
  if (water instanceof StandardMaterial) skyReflection(water, sky);
}

export interface FollowingWater {
  readonly follow: (x: number, z: number) => void;
  readonly dispose: () => void;
}

export function createFollowingWater(
  scene: Scene,
  layout: WorldMapLayout,
  sizeM: number = WATER_MIN_SIZE_M,
  subdivisions: number = WATER_DEFAULT_SUBDIVISIONS,
): FollowingWater {
  const size = Math.max(WATER_MIN_SIZE_M, sizeM);
  const half = size / 2;
  const maxDropM = curvatureDropAt(Math.hypot(half, half));
  const water = CreateGround(
    'world-water',
    { width: size, height: size, subdivisions: waterSubdivisionsFor(size, subdivisions) },
    scene,
  );
  water.position.y = layout.waterLevelM;
  const material = new StandardMaterial(WATER_MATERIAL_NAME, scene);
  material.diffuseColor = color3FromHexInt(TERRAIN_COLORS.WATER);
  material.emissiveColor = Color3.White();
  material.emissiveFresnelParameters = new FresnelParameters({
    leftColor: Color3.White(),
    rightColor: Color3.Black(),
    bias: WATER_STYLE.SKY_FRESNEL_BIAS,
    power: WATER_STYLE.SKY_FRESNEL_POWER,
  });
  skyReflection(material, DEFAULT_WATER_SKY);
  material.specularColor = color3FromHexInt(TERRAIN_COLORS.WATER_GLINT);
  material.specularPower = WATER_STYLE.SPECULAR_POWER;
  material.alpha = WATER_STYLE.ALPHA;
  attachPlanetCurvature(material);
  water.material = material;
  water.isPickable = false;
  water.doNotSyncBoundingInfo = true;
  water.setBoundingInfo(
    new BoundingInfo(
      new Vector3(-half, -maxDropM - WATER_BOUNDS_PAD_Y_M, -half),
      new Vector3(half, WATER_BOUNDS_PAD_Y_M, half),
    ),
  );
  let lastX = Number.NaN;
  let lastZ = Number.NaN;
  return {
    follow: (x, z) => {
      if (x === lastX && z === lastZ) return;
      lastX = x;
      lastZ = z;
      water.position.x = x;
      water.position.z = z;
    },
    dispose: () => {
      water.dispose(false, true);
      material.dispose();
    },
  };
}
