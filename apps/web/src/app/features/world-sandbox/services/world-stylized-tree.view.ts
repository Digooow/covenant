import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { vistaTreePalette } from '../vista/vista-palette';
import { vistaLeafFragment, withVistaCloudShadow } from '../vista/vista-shaders';
import { VISTA_ENABLED } from '../vista/vista-mode';
import { followGroundLight } from './world-ground-light';
import { NOISE_LUT_VALUE, NOISE_SAMPLER, groundNoiseOf } from './world-ground-tone';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import foliageData from './world-foliage-shaders.data.json';
import { WORLD_LIGHTING } from './world-sandbox-terrain';
import type { TreeFileTier } from './world-scenery-detail.model';
import shaderData from './world-stylized-tree-shaders.data.json';
import {
  STYLIZED_TREE_PALETTES,
  type StylizedSpeciesPaletteKey,
  buildStylizedTreeGeometry,
  stylizedPaletteKeyForSpecies,
} from './world-stylized-tree.model';
import {
  applyGrassWind,
  checkSceneFogChanged,
  createCameraUniformCache,
  createSceneFogCache,
  diffCameraUniforms,
  grassWindVersions,
  stepGrassWind,
} from './world-wind.model';

export const STYLIZED_TREE_SHADER_NAME = 'covenantStylizedTree';

const NO_DISTANCE_FADE = new Vector2(1_000_000, 1_000_010);
const SIGHT = foliageData.sight;
const SIGHT_BAND = new Vector4(
  SIGHT.CLEAR_INNER_M,
  SIGHT.CLEAR_OUTER_M,
  SIGHT.CAMERA_INNER_M,
  SIGHT.CAMERA_OUTER_M,
);

function ensureStylizedTreeShader(): void {
  const vs = `${STYLIZED_TREE_SHADER_NAME}VertexShader`;
  const fs = `${STYLIZED_TREE_SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) {
    Effect.ShadersStore[vs] = shaderData.vertex
      .join('\n')
      .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
      .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  }
  if (!Effect.ShadersStore[fs]) {
    Effect.ShadersStore[fs] = withVistaCloudShadow(
      vistaLeafFragment(shaderData.fragment).join('\n'),
      `uniform sampler2D ${NOISE_SAMPLER};\n${NOISE_LUT_VALUE}`,
    )
      .replace('__OVERHEAD_START__', SIGHT.OVERHEAD_START_M.toFixed(1))
      .replace('__OVERHEAD_END__', SIGHT.OVERHEAD_END_M.toFixed(1))
      .replace('__SEE_THROUGH_KEEP__', SIGHT.SEE_THROUGH_KEEP.toFixed(2));
  }
}

interface TickerEntry {
  readonly material: ShaderMaterial;
  needsSync: boolean;
  windVersion: number;
}

interface TickerCtx {
  readonly eye: Vector3 | null;
  readonly focus: Vector3 | null;
  readonly eyeChanged: boolean;
  readonly focusChanged: boolean;
  readonly curveChanged: boolean;
  readonly fogDirty: boolean;
  readonly appliedFog: number;
  readonly windVersion: number;
  readonly curveScratch: Vector4;
}

interface SceneTicker {
  readonly entries: Set<TickerEntry>;
  observer: Observer<Scene> | null;
}

const STYLIZED_TICKERS = new WeakMap<Scene, SceneTicker>();

function syncStylizedEntry(scene: Scene, entry: TickerEntry, ctx: TickerCtx): void {
  const force = entry.needsSync;
  if (force || entry.windVersion !== ctx.windVersion) {
    applyGrassWind(scene, entry.material, { wind: true, actors: false });
    entry.windVersion = ctx.windVersion;
  }
  if (force || ctx.curveChanged) updateShaderPlanetCurve(scene, entry.material, ctx.curveScratch);
  if (force || ctx.fogDirty) {
    entry.material.setColor3('fogColor', scene.fogColor);
    entry.material.setFloat('fogDensity', ctx.appliedFog);
  }
  if (ctx.eye && (force || ctx.eyeChanged)) entry.material.setVector3('cameraPos', ctx.eye);
  if (ctx.focus && (force || ctx.focusChanged)) entry.material.setVector3('focusPos', ctx.focus);
  entry.needsSync = false;
}

function createStylizedSceneTicker(scene: Scene): SceneTicker {
  const entries = new Set<TickerEntry>();
  const fog = createSceneFogCache();
  const camCache = createCameraUniformCache();
  const curveScratch = new Vector4();
  let appliedFog = 0;
  const observer = scene.onBeforeRenderObservable.add(() => {
    const camera = scene.activeCamera;
    const eye = camera?.globalPosition ?? null;
    const focus = camera instanceof TargetCamera ? camera.getTarget() : eye;
    const camDiff = diffCameraUniforms(camCache, eye, focus);
    const fogDensity = checkSceneFogChanged(scene, fog);
    if (fogDensity !== null) appliedFog = fogDensity;
    stepGrassWind(scene, Date.now());
    const ctx: TickerCtx = {
      eye,
      focus,
      ...camDiff,
      fogDirty: fogDensity !== null,
      appliedFog,
      windVersion: grassWindVersions(scene).windVersion,
      curveScratch,
    };
    for (const entry of entries) syncStylizedEntry(scene, entry, ctx);
  });
  return { entries, observer };
}

function registerStylizedTicker(scene: Scene, material: ShaderMaterial): void {
  let ticker = STYLIZED_TICKERS.get(scene);
  if (!ticker) {
    ticker = createStylizedSceneTicker(scene);
    STYLIZED_TICKERS.set(scene, ticker);
  }
  const entry: TickerEntry = { material, needsSync: true, windVersion: -1 };
  ticker.entries.add(entry);
  material.onDisposeObservable.addOnce(() => {
    const active = STYLIZED_TICKERS.get(scene);
    if (!active) return;
    active.entries.delete(entry);
    if (active.entries.size === 0) {
      if (active.observer) scene.onBeforeRenderObservable.remove(active.observer);
      STYLIZED_TICKERS.delete(scene);
    }
  });
}

/** Na vista a copa de perto escurece junto com o chão quando uma nuvem passa. */
function followVistaClouds(scene: Scene, material: ShaderMaterial): void {
  material.setTexture(NOISE_SAMPLER, groundNoiseOf(scene));
  const observer = scene.onBeforeRenderObservable.add(followGroundLight(scene, material));
  material.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(observer));
}

function createStylizedTreeMaterial(
  scene: Scene,
  name: string,
  paletteKey: StylizedSpeciesPaletteKey,
  heightM: number,
): ShaderMaterial {
  ensureStylizedTreeShader();
  const palette = vistaTreePalette(paletteKey, STYLIZED_TREE_PALETTES[paletteKey]);
  const material = new ShaderMaterial(name, scene, STYLIZED_TREE_SHADER_NAME, {
    attributes: ['position', 'normal', 'color'],
    uniforms: VISTA_ENABLED ? [...shaderData.uniforms, 'groundCloud'] : shaderData.uniforms,
    samplers: VISTA_ENABLED ? [NOISE_SAMPLER] : [],
  });
  if (VISTA_ENABLED) followVistaClouds(scene, material);
  const [dx, dy, dz] = WORLD_LIGHTING.KEY_DIRECTION;
  material.setColor3('shadowColor', new Color3(...palette.shadow));
  material.setColor3('midColor', new Color3(...palette.mid));
  material.setColor3('lightColor', new Color3(...palette.light));
  material.setColor3('barkDark', new Color3(...palette.barkDark));
  material.setColor3('barkLight', new Color3(...palette.barkLight));
  material.setVector3('sunDirection', new Vector3(dx, dy, dz).normalize());
  material.setFloat('heightM', heightM);
  material.setVector2('windBend', Vector2.Zero());
  material.setVector4('windGust', Vector4.Zero());
  material.setVector4('sight', SIGHT_BAND);
  material.setVector2('fadeRange', NO_DISTANCE_FADE);
  material.setColor3('fogColor', scene.fogColor);
  material.setColor3('skyTint', Color3.White());
  material.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  updateShaderPlanetCurve(scene, material, new Vector4());
  material.backFaceCulling = true;
  material.freeze();
  registerStylizedTicker(scene, material);
  return material;
}

export function buildStylizedTreeTemplate(
  scene: Scene,
  paletteKey: StylizedSpeciesPaletteKey,
  heightM: number,
  tier: TreeFileTier,
  variantSeed = 1,
): Mesh {
  const name = `env_estilizada_${paletteKey}-${tier}`;
  const geometry = buildStylizedTreeGeometry(paletteKey, heightM, tier, variantSeed);
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.colors = geometry.colors;
  data.indices = geometry.indices;
  data.applyToMesh(mesh);
  mesh.material = createStylizedTreeMaterial(scene, `${name}-mat`, paletteKey, heightM);
  mesh.isVisible = false;
  mesh.setEnabled(false);
  mesh.isPickable = false;
  return mesh;
}

export function buildStylizedTreeList(
  scene: Scene,
  models: readonly { readonly file: string; readonly heightM: number }[],
  tier: TreeFileTier,
): Mesh[] {
  const built = new Map<string, Mesh>();
  return models.map((model) => {
    const key = stylizedPaletteKeyForSpecies(model.file);
    const cacheKey = `${key}:${model.heightM}`;
    const existing = built.get(cacheKey);
    if (existing) return existing;
    const mesh = buildStylizedTreeTemplate(scene, key, model.heightM, tier);
    built.set(cacheKey, mesh);
    return mesh;
  });
}

export function buildStylizedTreeMaps(
  scene: Scene,
  tiers: readonly TreeFileTier[],
  treeModels: readonly { readonly file: string; readonly heightM: number }[],
  pineModels: readonly { readonly file: string; readonly heightM: number }[],
): { readonly trees: Map<TreeFileTier, Mesh[]>; readonly pines: Map<TreeFileTier, Mesh[]> } {
  const trees = new Map<TreeFileTier, Mesh[]>();
  const pines = new Map<TreeFileTier, Mesh[]>();
  for (const tier of tiers) {
    trees.set(tier, buildStylizedTreeList(scene, treeModels, tier));
    pines.set(tier, buildStylizedTreeList(scene, pineModels, tier));
  }
  return { trees, pines };
}
