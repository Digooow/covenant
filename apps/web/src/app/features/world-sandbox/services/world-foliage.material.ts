import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { updateShaderPlanetCurve } from './world-curvature.model';
import foliageData from './world-foliage-shaders.data.json';
import {
  FOLIAGE_SHADER_NAME,
  PAINTED_TREE_LOOK,
  ensureFoliageShaderRegistered,
} from './world-foliage.shader';
import { LEAF_COVERAGE_DEFINE, hasLeafCoverage } from './world-leaf-coverage.view';
import { WORLD_LIGHTING } from './world-sandbox-terrain';
import {
  applyGrassWind,
  checkSceneFogChanged,
  createCameraUniformCache,
  createSceneFogCache,
  grassWindVersions,
  isGrassWindMoving,
  stepGrassWind,
} from './world-wind.model';

export interface FoliagePalette {
  readonly shadow: number;
  readonly mid: number;
  readonly light: number;
}

export const FOLIAGE_PALETTES = foliageData.palettes as Readonly<
  Record<
    'leaf' | 'autumn' | 'pine' | 'grass' | 'straw' | 'reed' | 'withered' | 'neutral',
    FoliagePalette
  >
>;
export const FOLIAGE_WIND = foliageData.wind;
/** Variante do shader das árvores procedurais: casca e cards com dados na cor do vértice. */
export const CARDS_DEFINE = '#define CARDS';
export const OPAQUE_FAR_DEFINE = '#define OPAQUE_FAR';
/** Cachos de folhas virados para a câmera sobre a copa do modelo (ver `world-leaf-shell`). */
export const SHELL_DEFINE = '#define SHELL';
export type FoliageMaterialFlags =
  boolean | { readonly cards?: boolean; readonly opaqueFar?: boolean; readonly shell?: boolean };

function resolveFoliageFlags(flags: FoliageMaterialFlags): {
  readonly cards: boolean;
  readonly opaqueFar: boolean;
  readonly shell: boolean;
} {
  return typeof flags === 'boolean'
    ? { cards: flags, opaqueFar: false, shell: false }
    : {
        cards: flags.cards === true,
        opaqueFar: flags.opaqueFar === true,
        shell: flags.shell === true,
      };
}

function foliageAttributes(cards: boolean, shell: boolean): string[] {
  if (shell) return ['position', 'normal', 'uv', 'uv2'];
  return cards ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
}
const NO_DISTANCE_FADE = new Vector2(1_000_000, 1_000_010);
const NEUTRAL_PALETTE: FoliagePalette = FOLIAGE_PALETTES.neutral;
export const FOLIAGE_SIGHT = foliageData.sight;

export function createFoliageMaterial(
  scene: Scene,
  name: string,
  leafTexture: BaseTexture | null,
  palette: FoliagePalette,
  heightM: number,
  detail = 0,
  flags: FoliageMaterialFlags = false,
): ShaderMaterial {
  const { cards, opaqueFar, shell } = resolveFoliageFlags(flags);
  const defines: string[] = [];
  if (cards) defines.push(CARDS_DEFINE);
  if (opaqueFar) defines.push(OPAQUE_FAR_DEFINE);
  if (shell) defines.push(SHELL_DEFINE);
  if (hasLeafCoverage(scene)) defines.push(LEAF_COVERAGE_DEFINE);
  ensureFoliageShaderRegistered();
  const material = new ShaderMaterial(name, scene, FOLIAGE_SHADER_NAME, {
    attributes: foliageAttributes(cards, shell),
    uniforms: foliageData.uniforms,
    samplers: shell ? ['leafTexture', 'tintTexture'] : ['leafTexture'],
    defines,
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
  material.setColor3('skyTint', Color3.White());
  material.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  material.setVector3('painted', Vector3.Zero());
  material.setFloat('tintSpread', 0);
  material.setVector4('seasonCards', new Vector4(1, 0, 0, 0));
  material.setVector3('cardMotion', Vector3.Zero());
  material.setVector2('windBend', Vector2.Zero());
  material.setVector4('windGust', Vector4.Zero());
  updateShaderPlanetCurve(scene, material, new Vector4());
  material.backFaceCulling = false;
  material.freeze();
  registerFoliageTicker(scene, material);
  return material;
}

interface FoliageTickerEntry {
  readonly material: ShaderMaterial;
  readonly hasCards: boolean;
  needsSync: boolean;
  windVersion: number;
}

interface FoliageTickerCtx {
  elapsedSec: number;
  windMoving: boolean;
  eye: Vector3 | null;
  focus: Vector3 | null;
  readonly curveScratch: Vector4;
  eyeChanged: boolean;
  focusChanged: boolean;
  curveChanged: boolean;
  fogDirty: boolean;
  appliedFogDensity: number;
  windVersion: number;
}

interface FoliageSceneTicker {
  readonly entries: Set<FoliageTickerEntry>;
  readonly startedAt: number;
  observer: Observer<Scene> | null;
}

const FOLIAGE_TICKERS = new WeakMap<Scene, FoliageSceneTicker>();

function updateCameraCache(
  cache: ReturnType<typeof createCameraUniformCache>,
  eye: Vector3 | null,
  focus: Vector3 | null,
  ctx: FoliageTickerCtx,
): void {
  ctx.eyeChanged = false;
  ctx.curveChanged = false;
  if (eye) {
    ctx.eyeChanged = cache.eyeX !== eye.x || cache.eyeY !== eye.y || cache.eyeZ !== eye.z;
    ctx.curveChanged = cache.curveX !== eye.x || cache.curveZ !== eye.z;
    if (ctx.eyeChanged) {
      cache.eyeX = eye.x;
      cache.eyeY = eye.y;
      cache.eyeZ = eye.z;
    }
    if (ctx.curveChanged) {
      cache.curveX = eye.x;
      cache.curveZ = eye.z;
    }
  }
  ctx.focusChanged = Boolean(
    focus && (cache.focusX !== focus.x || cache.focusY !== focus.y || cache.focusZ !== focus.z),
  );
  if (focus && ctx.focusChanged) {
    cache.focusX = focus.x;
    cache.focusY = focus.y;
    cache.focusZ = focus.z;
  }
}

function shouldTickFoliageTime(
  entry: FoliageTickerEntry,
  ctx: FoliageTickerCtx,
  force: boolean,
): boolean {
  return force || entry.hasCards || ctx.windMoving;
}

function syncFoliageEntry(scene: Scene, entry: FoliageTickerEntry, ctx: FoliageTickerCtx): void {
  const force = entry.needsSync;
  if (shouldTickFoliageTime(entry, ctx, force)) entry.material.setFloat('time', ctx.elapsedSec);
  if (force || entry.windVersion !== ctx.windVersion) {
    applyGrassWind(scene, entry.material, { wind: true, actors: false });
    entry.windVersion = ctx.windVersion;
  }
  if (force || ctx.curveChanged) {
    updateShaderPlanetCurve(scene, entry.material, ctx.curveScratch);
  }
  if (force || ctx.fogDirty) {
    entry.material.setColor3('fogColor', scene.fogColor);
    entry.material.setFloat('fogDensity', ctx.appliedFogDensity);
  }
  if (ctx.eye && (force || ctx.eyeChanged)) entry.material.setVector3('cameraPos', ctx.eye);
  if (ctx.focus && (force || ctx.focusChanged)) entry.material.setVector3('focusPos', ctx.focus);
  entry.needsSync = false;
}

function registerFoliageTicker(scene: Scene, material: ShaderMaterial): void {
  let ticker = FOLIAGE_TICKERS.get(scene);
  if (!ticker) {
    const entries = new Set<FoliageTickerEntry>();
    const startedAt = performance.now();
    const fog = createSceneFogCache();
    const camCache = createCameraUniformCache();
    const ctx: FoliageTickerCtx = {
      elapsedSec: 0,
      windMoving: false,
      eye: null,
      focus: null,
      curveScratch: new Vector4(),
      eyeChanged: false,
      focusChanged: false,
      curveChanged: false,
      fogDirty: false,
      appliedFogDensity: 0,
      windVersion: -1,
    };
    const created: FoliageSceneTicker = { entries, startedAt, observer: null };
    created.observer = scene.onBeforeRenderObservable.add(() => {
      const camera = scene.activeCamera;
      const eye = camera?.globalPosition ?? null;
      const focus = camera instanceof TargetCamera ? camera.getTarget() : eye;
      updateCameraCache(camCache, eye, focus, ctx);
      const fogDensity = checkSceneFogChanged(scene, fog);
      if (fogDensity !== null) ctx.appliedFogDensity = fogDensity;
      stepGrassWind(scene, Date.now());
      ctx.elapsedSec = (performance.now() - startedAt) / 1000;
      ctx.windMoving = isGrassWindMoving(scene);
      ctx.eye = eye;
      ctx.focus = focus;
      ctx.fogDirty = fogDensity !== null;
      ctx.windVersion = grassWindVersions(scene).windVersion;
      for (const entry of entries) syncFoliageEntry(scene, entry, ctx);
    });
    ticker = created;
    FOLIAGE_TICKERS.set(scene, ticker);
  }
  const hasCards = Boolean(material.options.defines?.includes(CARDS_DEFINE));
  const entry: FoliageTickerEntry = { material, hasCards, needsSync: true, windVersion: -1 };
  ticker.entries.add(entry);
  material.onDisposeObservable.addOnce(() => {
    const active = FOLIAGE_TICKERS.get(scene);
    if (!active) return;
    active.entries.delete(entry);
    if (active.entries.size === 0) {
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
  albedoGain = 1,
  flags: FoliageMaterialFlags = false,
): ShaderMaterial {
  const material = createFoliageMaterial(scene, name, texture, NEUTRAL_PALETTE, heightM, 0, flags);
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
    new Vector3(
      1,
      PAINTED_TREE_LOOK.SHADE_FLOOR * albedoGain,
      PAINTED_TREE_LOOK.SUN_GAIN * albedoGain,
    ),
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
