import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import {
  FOLIAGE_SHADER_NAME,
  PAINTED_TREE_LOOK,
  ensureFoliageShaderRegistered,
} from './world-foliage.shader';
import { WORLD_LIGHTING } from './world-sandbox-terrain';
import { checkSceneFogChanged, createSceneFogCache } from './world-wind.model';

export interface FoliagePalette {
  readonly shadow: number;
  readonly mid: number;
  readonly light: number;
}

export const FOLIAGE_PALETTES = {
  leaf: { shadow: 0x2c5b31, mid: 0x5c9a3c, light: 0xb5d36a },
  autumn: { shadow: 0x8b4a1c, mid: 0xd9822f, light: 0xf2c55c },
  pine: { shadow: 0x1f4a2e, mid: 0x3f7a3a, light: 0x8ab35a },
  grass: { shadow: 0x3f6b2a, mid: 0x6fa13f, light: 0xbcd879 },
} as const satisfies Record<string, FoliagePalette>;

/** Árvores paradas até o vento global chegar nelas: ele passa a amplitude pelo uniform `wind.y`. */
export const FOLIAGE_WIND = {
  SPEED: 1.6,
  AMPLITUDE_M: 0,
  SPATIAL_FREQUENCY: 0.35,
  ALPHA_CUTOFF: 0.28,
} as const;

const NO_DISTANCE_FADE = new Vector2(1_000_000, 1_000_010);

const NEUTRAL_PALETTE: FoliagePalette = { shadow: 0xffffff, mid: 0xffffff, light: 0xffffff };

export const FOLIAGE_SIGHT = {
  CLEAR_INNER_M: 2,
  CLEAR_OUTER_M: 2.8,
  CAMERA_INNER_M: 1.5,
  CAMERA_OUTER_M: 2.5,
} as const;

export function createFoliageMaterial(
  scene: Scene,
  name: string,
  leafTexture: BaseTexture | null,
  palette: FoliagePalette,
  heightM: number,
  detail = 0,
): ShaderMaterial {
  ensureFoliageShaderRegistered();
  const material = new ShaderMaterial(name, scene, FOLIAGE_SHADER_NAME, {
    attributes: ['position', 'normal', 'uv'],
    uniforms: [
      'world',
      'viewProjection',
      'time',
      'heightM',
      'wind',
      'shadowColor',
      'midColor',
      'lightColor',
      'sunDirection',
      'alphaCutoff',
      'detail',
      'cameraPos',
      'focusPos',
      'sight',
      'fadeRange',
      'fogColor',
      'fogDensity',
      'painted',
      'tintSpread',
    ],
    samplers: ['leafTexture'],
  });
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  if (leafTexture) material.setTexture('leafTexture', leafTexture);
  material.setFloat('heightM', heightM);
  material.setVector3(
    'wind',
    new Vector3(
      FOLIAGE_WIND.SPEED,
      FOLIAGE_WIND.AMPLITUDE_M * heightM,
      FOLIAGE_WIND.SPATIAL_FREQUENCY,
    ),
  );
  material.setColor3('shadowColor', color3FromHexInt(palette.shadow));
  material.setColor3('midColor', color3FromHexInt(palette.mid));
  material.setColor3('lightColor', color3FromHexInt(palette.light));
  material.setVector3('sunDirection', new Vector3(x, y, z).normalize());
  material.setFloat('alphaCutoff', FOLIAGE_WIND.ALPHA_CUTOFF);
  material.setFloat('detail', detail);
  material.setVector4('sight', SIGHT_BAND);
  material.setVector2('fadeRange', NO_DISTANCE_FADE);
  material.setColor3('fogColor', scene.fogColor);
  material.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  material.setVector3('painted', Vector3.Zero());
  material.setFloat('tintSpread', 0);
  material.backFaceCulling = false;
  registerFoliageTicker(scene, material);
  return material;
}

interface FoliageSceneTicker {
  readonly materials: Set<ShaderMaterial>;
  readonly startedAt: number;
  observer: Observer<Scene> | null;
}

const FOLIAGE_TICKERS = new WeakMap<Scene, FoliageSceneTicker>();

function registerFoliageTicker(scene: Scene, material: ShaderMaterial): void {
  let ticker = FOLIAGE_TICKERS.get(scene);
  if (!ticker) {
    const materials = new Set<ShaderMaterial>();
    const startedAt = performance.now();
    const fog = createSceneFogCache();
    const created: FoliageSceneTicker = { materials, startedAt, observer: null };
    created.observer = scene.onBeforeRenderObservable.add(() => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const camera = scene.activeCamera;
      const eye = camera?.globalPosition ?? null;
      const focus = camera instanceof TargetCamera ? camera.getTarget() : eye;
      const fogDensity = checkSceneFogChanged(scene, fog);
      for (const entry of materials) {
        entry.setFloat('time', elapsedSec);
        if (fogDensity !== null) {
          entry.setColor3('fogColor', scene.fogColor);
          entry.setFloat('fogDensity', fogDensity);
        }
        if (eye && focus) {
          entry.setVector3('cameraPos', eye);
          entry.setVector3('focusPos', focus);
        }
      }
    });
    ticker = created;
    FOLIAGE_TICKERS.set(scene, ticker);
  }
  ticker.materials.add(material);
  material.onDisposeObservable.addOnce(() => {
    const active = FOLIAGE_TICKERS.get(scene);
    if (!active) return;
    active.materials.delete(material);
    if (active.materials.size === 0) {
      if (active.observer) scene.onBeforeRenderObservable.remove(active.observer);
      FOLIAGE_TICKERS.delete(scene);
    }
  });
}

export function createPaintedFoliageMaterial(
  scene: Scene,
  name: string,
  texture: BaseTexture | null,
  heightM: number,
): ShaderMaterial {
  const material = createFoliageMaterial(scene, name, texture, NEUTRAL_PALETTE, heightM);
  material.setVector3(
    'wind',
    new Vector3(
      FOLIAGE_WIND.SPEED,
      FOLIAGE_WIND.AMPLITUDE_M * PAINTED_TREE_LOOK.WIND_SHARE * heightM,
      FOLIAGE_WIND.SPATIAL_FREQUENCY,
    ),
  );
  material.setVector3(
    'painted',
    new Vector3(1, PAINTED_TREE_LOOK.SHADE_FLOOR, PAINTED_TREE_LOOK.SUN_GAIN),
  );
  material.setFloat('tintSpread', PAINTED_TREE_LOOK.TINT_SPREAD);
  return material;
}

export function setFoliageFadeRange(
  material: Material | null | undefined,
  startM: number,
  endM: number,
): void {
  const safeRange = new Vector2(startM, Math.max(startM + 1, endM));
  if (material instanceof ShaderMaterial && material.options.uniforms.includes('fadeRange')) {
    material.setVector2('fadeRange', safeRange);
  } else if (material instanceof MultiMaterial) {
    for (const sub of material.subMaterials) setFoliageFadeRange(sub, startM, endM);
  }
}

const SIGHT_BAND = new Vector4(
  FOLIAGE_SIGHT.CLEAR_INNER_M,
  FOLIAGE_SIGHT.CLEAR_OUTER_M,
  FOLIAGE_SIGHT.CAMERA_INNER_M,
  FOLIAGE_SIGHT.CAMERA_OUTER_M,
);
