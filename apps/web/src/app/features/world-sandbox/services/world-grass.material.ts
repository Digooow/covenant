import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Constants } from '@babylonjs/core/Engines/constants';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { followTreeShade, VISTA_GRASS, vistaGrassInputs } from '../vista/vista-grass';
import { vistaGrassFragment } from '../vista/vista-shaders';
import { WORLD_LIGHTING } from './world-sandbox-terrain';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import { followGroundLight, syncGroundLight } from './world-ground-light';
import { MEADOW_SAMPLER, meadowTextureOf } from './world-meadow-top';
import { NOISE_SAMPLER, groundNoiseOf, withGroundTone } from './world-ground-tone';
import {
  GRASS_WIND_GLSL,
  applyGrassWind,
  checkSceneFogChanged,
  createCameraUniformCache,
  createSceneFogCache,
  diffCameraUniforms,
  grassWindVersions,
  stepGrassWind,
} from './world-wind.model';
import grassShaders from './world-grass-shaders.data.json';
import {
  GRASS_UNIFORMS,
  type GrassShaderVariant,
  rememberGrassOptions,
} from './world-grass-variant.util';

export const GRASS_LOOK = {
  BASE: '#3d7d34',
  TIP: '#a6d953',
  SHAFT: '#fff2be',
} as const;

export interface GrassMaterialOptions {
  readonly name: string;
  readonly fade: readonly [inStart: number, inEnd: number, outStart: number, outEnd: number];
  readonly edgeBlend: boolean;
  readonly flowerKit: boolean;
  /** Folhagem rasteira: dobra bem menos com o vento, para a folha deitada não esticar. */
  readonly stiff?: boolean;
  /** `fade` medido da câmera (3D), não do herói: a grama fina só existe com o zoom perto. */
  readonly fadeByCamera?: boolean;
  /**
   * Largura média da lâmina (m) numa malha com eixo por lâmina (uv2): longe da câmera o shader
   * alarga cada lâmina em volta do próprio eixo para ela nunca ficar com menos de ~1,6 pixel.
   */
  readonly bladeWidthM?: number;
  /** Dobra a grama quando jogadores passam por cima (desligado nos anéis far/horizon). */
  readonly withActors?: boolean;
}

/**
 * A névoa da grama é calculada por vértice: uma lâmina mede menos de um metro e a névoa muda em
 * centenas de metros, então a cor é a mesma e cada pixel de grama deixa de refazer a conta.
 */
export const GRASS_VERTEX = grassShaders.grassVertex
  .join('\n')
  .replace('__GRASS_WIND_GLSL__', GRASS_WIND_GLSL)
  .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
  .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
const GRASS_FRAGMENT = withGroundTone(
  vistaGrassFragment(grassShaders.grassFragment).join('\n'),
  GRASS_LOOK.BASE,
  GRASS_LOOK.TIP,
);
const SHAFT_VERTEX = grassShaders.shaftVertex.join('\n');
const SHAFT_FRAGMENT = grassShaders.shaftFragment.join('\n');

interface GrassTickerEntry {
  readonly material: ShaderMaterial;
  readonly withFog: boolean;
  readonly withActors: boolean;
  readonly usesTime: boolean;
  readonly bladePivot: boolean;
  needsSync: boolean;
  windVersion: number;
  actorsVersion: number;
  readonly followGround: () => void;
}

interface GrassSceneTicker {
  readonly entries: Set<GrassTickerEntry>;
  readonly startedAt: number;
  observer: Observer<Scene> | null;
}

const GRASS_TICKERS = new WeakMap<Scene, GrassSceneTicker>();

interface GrassTickerCtx {
  elapsedSec: number;
  cameraPos: Vector3 | null;
  focus: Vector3 | null;
  readonly curveScratch: Vector4;
  eyeChanged: boolean;
  focusChanged: boolean;
  pixelSpan: number;
  pixelSpanChanged: boolean;
  curveChanged: boolean;
  fogDensity: number | null;
  appliedFogDensity: number;
  windVersion: number;
  actorsVersion: number;
}

function syncGrassFogAndWind(
  scene: Scene,
  entry: GrassTickerEntry,
  ctx: GrassTickerCtx,
  force: boolean,
): void {
  const windChanged = force || entry.windVersion !== ctx.windVersion;
  const actorsChanged = entry.withActors && (force || entry.actorsVersion !== ctx.actorsVersion);
  if (windChanged || actorsChanged) {
    applyGrassWind(scene, entry.material, { wind: windChanged, actors: actorsChanged });
    entry.windVersion = ctx.windVersion;
    if (actorsChanged) entry.actorsVersion = ctx.actorsVersion;
  }
  if (force || ctx.curveChanged) updateShaderPlanetCurve(scene, entry.material, ctx.curveScratch);
  if (ctx.focus && (force || ctx.focusChanged)) entry.material.setVector3('focusPos', ctx.focus);
  if (force || ctx.fogDensity !== null) {
    entry.material.setColor3('fogColor', scene.fogColor);
    entry.material.setFloat('fogDensity', ctx.appliedFogDensity);
  }
}

function syncGrassEntry(scene: Scene, entry: GrassTickerEntry, ctx: GrassTickerCtx): void {
  const force = entry.needsSync;
  if (entry.usesTime) entry.material.setFloat('time', ctx.elapsedSec);
  if (ctx.cameraPos && (force || ctx.eyeChanged)) {
    entry.material.setVector3('cameraPos', ctx.cameraPos);
  }
  if (entry.bladePivot && (force || ctx.pixelSpanChanged)) {
    entry.material.setFloat('pixelSpan', ctx.pixelSpan);
  }
  if (entry.withFog) entry.followGround();
  if (entry.withFog) syncGrassFogAndWind(scene, entry, ctx, force);
  entry.needsSync = false;
}

/** Metros por pixel a 1 m da câmera: a lâmina longe é alargada para seguir visível. */
function pixelSpanOf(scene: Scene): number {
  const camera = scene.activeCamera;
  if (!camera) return 0;
  return (2 * Math.tan(camera.fov / 2)) / Math.max(1, scene.getEngine().getRenderHeight());
}

interface TrackOptions {
  readonly withFog: boolean;
  readonly withActors: boolean;
  readonly usesTime: boolean;
  readonly bladePivot?: boolean;
}

function createGrassTickerCtx(): GrassTickerCtx {
  return {
    elapsedSec: 0,
    cameraPos: null,
    focus: null,
    curveScratch: new Vector4(),
    eyeChanged: false,
    focusChanged: false,
    pixelSpan: 0,
    pixelSpanChanged: false,
    curveChanged: false,
    fogDensity: null,
    appliedFogDensity: 0,
    windVersion: -1,
    actorsVersion: -1,
  };
}

function trackFrame(scene: Scene, material: ShaderMaterial, opts: TrackOptions): void {
  let ticker = GRASS_TICKERS.get(scene);
  if (!ticker) {
    const entries = new Set<GrassTickerEntry>();
    const startedAt = performance.now();
    const fog = createSceneFogCache();
    const camCache = createCameraUniformCache();
    const ctx = createGrassTickerCtx();
    let lastPixelSpan = -1;
    const created: GrassSceneTicker = { entries, startedAt, observer: null };
    created.observer = scene.onBeforeRenderObservable.add(() => {
      const camera = scene.activeCamera;
      const cameraPos = camera?.globalPosition ?? null;
      const focus = camera instanceof TargetCamera ? camera.getTarget() : cameraPos;
      const camDiff = diffCameraUniforms(camCache, cameraPos, focus);
      const fogDensity = checkSceneFogChanged(scene, fog);
      if (fogDensity !== null) ctx.appliedFogDensity = fogDensity;
      stepGrassWind(scene, Date.now());
      const { windVersion, actorsVersion } = grassWindVersions(scene);
      const pixelSpan = pixelSpanOf(scene);
      ctx.pixelSpan = pixelSpan;
      ctx.pixelSpanChanged = pixelSpan !== lastPixelSpan;
      lastPixelSpan = pixelSpan;
      ctx.elapsedSec = (performance.now() - startedAt) / 1000;
      ctx.cameraPos = cameraPos;
      ctx.focus = focus;
      ctx.eyeChanged = camDiff.eyeChanged;
      ctx.focusChanged = camDiff.focusChanged;
      ctx.curveChanged = camDiff.curveChanged;
      ctx.fogDensity = fogDensity;
      ctx.windVersion = windVersion;
      ctx.actorsVersion = actorsVersion;
      syncGroundLight(scene);
      for (const entry of entries) syncGrassEntry(scene, entry, ctx);
    });
    ticker = created;
    GRASS_TICKERS.set(scene, ticker);
  }
  const entry: GrassTickerEntry = {
    material,
    withFog: opts.withFog,
    withActors: opts.withActors,
    usesTime: opts.usesTime,
    bladePivot: opts.bladePivot === true,
    needsSync: true,
    windVersion: -1,
    actorsVersion: -1,
    followGround: followGroundLight(scene, material),
  };
  ticker.entries.add(entry);
  material.onDisposeObservable.addOnce(() => {
    const active = GRASS_TICKERS.get(scene);
    if (!active) return;
    active.entries.delete(entry);
    if (active.entries.size === 0) {
      if (active.observer) scene.onBeforeRenderObservable.remove(active.observer);
      GRASS_TICKERS.delete(scene);
    }
  });
}

const USUAL_GRASS_SHADER: GrassShaderVariant = {
  name: 'covenantGrass',
  vertex: GRASS_VERTEX,
  instanceAttributes: ['tint'],
};
const SHAFT_SHADER_NAME = 'covenantLightShaft';

function ensureShaderRegistered(name: string, vertex: string, fragment: string): void {
  if (!Effect.ShadersStore[`${name}VertexShader`]) {
    Effect.ShadersStore[`${name}VertexShader`] = vertex;
  }
  if (!Effect.ShadersStore[`${name}FragmentShader`]) {
    Effect.ShadersStore[`${name}FragmentShader`] = fragment;
  }
}

/**
 * Gancho para o sistema de vento: desloca a ponta das lâminas em metros (x, z), mais na ponta
 * que na raiz. Sem vento a grama fica parada; não há animação própria no shader.
 */
export function setGrassWindBend(material: ShaderMaterial, x: number, z: number): void {
  material.setVector2('windBend', new Vector2(x, z));
}

export function createGrassMaterial(
  scene: Scene,
  options: GrassMaterialOptions,
  shader: GrassShaderVariant = USUAL_GRASS_SHADER,
): ShaderMaterial {
  ensureShaderRegistered(shader.name, shader.vertex, GRASS_FRAGMENT);
  const bladePivot = options.bladeWidthM !== undefined;
  const material = new ShaderMaterial(options.name, scene, shader.name, {
    attributes: [
      'position',
      'normal',
      'uv',
      ...shader.instanceAttributes,
      ...(options.flowerKit || bladePivot ? ['uv2'] : []),
    ],
    defines: [
      ...(bladePivot ? ['#define BLADE_PIVOT'] : []),
      ...(options.flowerKit ? ['#define FLOWER_KIT'] : []),
      ...(options.stiff ? ['#define STIFF_SWAY'] : []),
      ...(options.fadeByCamera ? ['#define CAMERA_FADE'] : []),
      ...(options.withActors === false ? [] : ['#define WITH_ACTORS']),
    ],
    uniforms: [...GRASS_UNIFORMS, ...vistaGrassInputs().uniforms],
    samplers: [NOISE_SAMPLER, MEADOW_SAMPLER, ...vistaGrassInputs().samplers],
  });
  material.setTexture(NOISE_SAMPLER, groundNoiseOf(scene));
  material.setTexture(MEADOW_SAMPLER, meadowTextureOf(scene));
  rememberGrassOptions(material, options);
  followTreeShade(scene, material);
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  material.setVector3('sunDirection', new Vector3(x, y, z).normalize());
  material.setColor3('baseColor', Color3.FromHexString(VISTA_GRASS?.BASE ?? GRASS_LOOK.BASE));
  material.setColor3('tipColor', Color3.FromHexString(VISTA_GRASS?.TIP ?? GRASS_LOOK.TIP));
  material.setColor3('skyTint', Color3.White());
  followGroundLight(scene, material)();
  material.setVector4('fade', new Vector4(...options.fade));
  material.setVector3('focusPos', Vector3.Zero());
  material.setFloat('edgeBlend', options.edgeBlend ? 1 : 0);
  setGrassWindBend(material, 0, 0);
  material.setFloat('bladeWidth', options.bladeWidthM ?? 1);
  material.setFloat('pixelSpan', pixelSpanOf(scene));
  updateShaderPlanetCurve(scene, material, new Vector4());
  material.backFaceCulling = false;
  material.freeze();
  trackFrame(scene, material, {
    withFog: true,
    withActors: options.withActors !== false,
    usesTime: false,
    bladePivot,
  });
  return material;
}

export function createLightShaftMaterial(scene: Scene): ShaderMaterial {
  ensureShaderRegistered(SHAFT_SHADER_NAME, SHAFT_VERTEX, SHAFT_FRAGMENT);
  const material = new ShaderMaterial('world-light-shaft', scene, SHAFT_SHADER_NAME, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'viewProjection', 'cameraPos', 'time', 'shaftColor', 'skyTint'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setColor3('shaftColor', Color3.FromHexString(GRASS_LOOK.SHAFT));
  material.setColor3('skyTint', Color3.White());
  material.freeze();
  trackFrame(scene, material, { withFog: false, withActors: false, usesTime: true });
  return material;
}
