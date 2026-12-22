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
import { WORLD_LIGHTING } from './world-sandbox-terrain';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import {
  GRASS_WIND_GLSL,
  applyGrassWind,
  checkSceneFogChanged,
  createSceneFogCache,
  stepGrassWind,
} from './world-wind.model';
import grassShaders from './world-grass-shaders.data.json';

export const GRASS_LOOK = {
  BASE: '#2a5f1f',
  TIP: '#8ec047',
  GROUND: '#5c8d38',
  SHAFT: '#ffedad',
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
  /** Some a menos de [início, fim] m da câmera, onde a grama fina assume. */
  readonly cameraFade?: readonly [number, number];
  /** Dobra a grama quando jogadores passam por cima (desligado nos anéis far/horizon). */
  readonly withActors?: boolean;
}

const GRASS_VERTEX = grassShaders.grassVertex
  .join('\n')
  .replace('__GRASS_WIND_GLSL__', GRASS_WIND_GLSL)
  .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
const GRASS_FRAGMENT = grassShaders.grassFragment.join('\n');
const SHAFT_VERTEX = grassShaders.shaftVertex.join('\n');
const SHAFT_FRAGMENT = grassShaders.shaftFragment.join('\n');

interface GrassTickerEntry {
  readonly material: ShaderMaterial;
  readonly withFog: boolean;
}

interface GrassSceneTicker {
  readonly entries: Set<GrassTickerEntry>;
  readonly startedAt: number;
  observer: Observer<Scene> | null;
}

const GRASS_TICKERS = new WeakMap<Scene, GrassSceneTicker>();

function trackFrame(scene: Scene, material: ShaderMaterial, withFog: boolean): void {
  let ticker = GRASS_TICKERS.get(scene);
  if (!ticker) {
    const entries = new Set<GrassTickerEntry>();
    const startedAt = performance.now();
    const fog = createSceneFogCache();
    const curveScratch = new Vector4();
    const created: GrassSceneTicker = { entries, startedAt, observer: null };
    created.observer = scene.onBeforeRenderObservable.add(() => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const camera = scene.activeCamera;
      const focus =
        camera instanceof TargetCamera ? camera.getTarget() : (camera?.globalPosition ?? null);
      const fogDensity = checkSceneFogChanged(scene, fog);
      stepGrassWind(scene, Date.now());
      for (const entry of entries) {
        entry.material.setFloat('time', elapsedSec);
        if (camera) entry.material.setVector3('cameraPos', camera.globalPosition);
        if (entry.withFog) {
          applyGrassWind(scene, entry.material);
          updateShaderPlanetCurve(scene, entry.material, curveScratch);
          if (focus) entry.material.setVector3('focusPos', focus);
          if (fogDensity !== null) {
            entry.material.setColor3('fogColor', scene.fogColor);
            entry.material.setFloat('fogDensity', fogDensity);
          }
        }
      }
    });
    ticker = created;
    GRASS_TICKERS.set(scene, ticker);
  }
  const entry: GrassTickerEntry = { material, withFog };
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

const GRASS_SHADER_NAME = 'covenantGrass';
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

export function createGrassMaterial(scene: Scene, options: GrassMaterialOptions): ShaderMaterial {
  ensureShaderRegistered(GRASS_SHADER_NAME, GRASS_VERTEX, GRASS_FRAGMENT);
  const material = new ShaderMaterial(options.name, scene, GRASS_SHADER_NAME, {
    attributes: ['position', 'normal', 'uv', 'tint', ...(options.flowerKit ? ['uv2'] : [])],
    defines: [
      ...(options.flowerKit ? ['#define FLOWER_KIT'] : []),
      ...(options.stiff ? ['#define STIFF_SWAY'] : []),
      ...(options.fadeByCamera ? ['#define CAMERA_FADE'] : []),
      ...(options.withActors === false ? [] : ['#define WITH_ACTORS']),
    ],
    uniforms: [
      'world',
      'viewProjection',
      'time',
      'cameraPos',
      'focusPos',
      'fade',
      'edgeBlend',
      'windBend',
      'windGust',
      'grassActors',
      'baseColor',
      'tipColor',
      'sunDirection',
      'fogColor',
      'skyTint',
      'fogDensity',
      'groundColor',
      'planetCurve',
    ],
  });
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  material.setVector3('sunDirection', new Vector3(x, y, z).normalize());
  material.setColor3('baseColor', Color3.FromHexString(GRASS_LOOK.BASE));
  material.setColor3('tipColor', Color3.FromHexString(GRASS_LOOK.TIP));
  material.setColor3('groundColor', Color3.FromHexString(GRASS_LOOK.GROUND));
  material.setColor3('skyTint', Color3.White());
  material.setVector4('fade', new Vector4(...options.fade));
  material.setVector3('focusPos', Vector3.Zero());
  material.setFloat('edgeBlend', options.edgeBlend ? 1 : 0);
  setGrassWindBend(material, 0, 0);
  material.setVector2('cameraFade', new Vector2(...(options.cameraFade ?? [-2, -1])));
  updateShaderPlanetCurve(scene, material, new Vector4());
  material.backFaceCulling = false;
  trackFrame(scene, material, true);
  return material;
}

export function createLightShaftMaterial(scene: Scene): ShaderMaterial {
  ensureShaderRegistered(SHAFT_SHADER_NAME, SHAFT_VERTEX, SHAFT_FRAGMENT);
  const material = new ShaderMaterial('world-light-shaft', scene, SHAFT_SHADER_NAME, {
    attributes: ['position', 'uv'],
    uniforms: ['world', 'viewProjection', 'cameraPos', 'time', 'shaftColor'],
    needAlphaBlending: true,
  });
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setColor3('shaftColor', Color3.FromHexString(GRASS_LOOK.SHAFT));
  trackFrame(scene, material, false);
  return material;
}
