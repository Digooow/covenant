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
import { GRASS_WIND_GLSL, applyGrassWind, stepGrassWind } from './world-wind.model';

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
}

const GRASS_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
attribute vec4 tint;
#ifdef FLOWER_KIT
attribute vec2 uv2;
#endif
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform float time;
uniform vec3 cameraPos;
uniform vec3 focusPos;
uniform vec4 fade;
uniform float edgeBlend;
uniform vec2 windBend;
uniform vec2 cameraFade;
varying float vHeight;
varying float vHead;
varying vec4 vTint;
varying vec3 vNormal;
varying float vDist;
varying float vEdge;
varying vec2 vRoot;
${GRASS_WIND_GLSL}
void main(void) {
  #include<instancesVertex>
  vec3 root = finalWorld[3].xyz;
  float radialJitter = (fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 18.0;
  float camDist = max(0.0, distance(root, cameraPos) + radialJitter * 0.2);
#ifdef CAMERA_FADE
  float dist = camDist;
#else
  float dist = max(0.0, distance(root.xz, focusPos.xz) + radialJitter);
#endif
  float shrink = smoothstep(fade.x, fade.y, dist) * (1.0 - smoothstep(fade.z, fade.w, dist))
    * smoothstep(cameraFade.x, cameraFade.y, camDist);
  if (shrink <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vEdge = smoothstep(fade.z * 0.72, fade.w, dist) * edgeBlend;
  vec3 local = position;
  local.y *= shrink;
#ifdef FLOWER_KIT
  if (uv2.x > -0.5 && abs(uv2.x - tint.a) > 0.5) local = vec3(0.0);
#endif
  vec4 worldPos = finalWorld * vec4(local, 1.0);
  float h = uv.y;
  float bend = h * h * shrink;
#ifdef STIFF_SWAY
  bend *= 0.22;
#endif
  vec3 shove = grassDisplacement(root.xz, h, max(0.05, worldPos.y - root.y));
  worldPos.xyz += shove * bend;
  vHeight = h;
  vRoot = root.xz;
  vHead = uv.x;
  vTint = tint;
  vec3 bent = mat3(finalWorld) * normal;
  vNormal = bent / max(length(bent), 0.0001);
  vDist = distance(worldPos.xyz, cameraPos);
  gl_Position = viewProjection * worldPos;
}
`;

const GRASS_FRAGMENT = `
precision highp float;
uniform vec3 baseColor;
uniform vec3 tipColor;
uniform vec3 sunDirection;
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec3 groundColor;
varying vec2 vRoot;
varying float vEdge;
varying float vHeight;
varying float vHead;
varying vec4 vTint;
varying vec3 vNormal;
varying float vDist;
void main(void) {
  float h = clamp(vHeight, 0.0, 1.0);
  vec3 n = vNormal / max(length(vNormal), 0.0001);
  if (!gl_FrontFacing) n = -n;
  vec3 lifted = n + vec3(0.0, 0.6, 0.0);
  float sun = clamp(dot(lifted / max(length(lifted), 0.0001), -sunDirection), 0.0, 1.0);
#ifdef FLOWER_KIT
  vec3 grassTint = vec3(1.0);
#else
  vec3 grassTint = mix(vec3(1.0), vTint.rgb, clamp(vTint.a, 0.0, 1.0));
#endif
  vec3 blade = mix(baseColor, tipColor, pow(h, 0.9)) * grassTint;
  vec3 paint = vTint.rgb;
  paint = mix(paint, vec3(1.0, 0.8, 0.16), step(1.5, vHead));
  paint = mix(paint, vec3(0.97, 0.96, 0.9), step(2.5, vHead));
  paint = mix(paint, vec3(0.22, 0.15, 0.08), step(3.5, vHead));
  float petal = step(0.5, vHead);
  float petalShade = clamp(dot(n, -sunDirection) * 0.45 + 0.55, 0.45, 1.1) * (0.82 + (n.y * 0.5 + 0.5) * 0.24);
  vec3 flowerColor = mix(paint * 0.72, paint * 1.12, h) * petalShade;
  vec3 color = mix(blade, flowerColor, petal);
  float light = 0.86 + sun * 0.3 + h * h * 0.12;
  float tipSun = pow(clamp(dot(n, -sunDirection) * 0.5 + 0.5, 0.0, 1.0), 2.0) * smoothstep(0.35, 1.0, h) * 0.14;
  float ao = mix(0.52, 1.0, smoothstep(0.0, 0.48, h));
  color *= mix(light * ao + tipSun, 1.0, petal);
  float meadow = sin(vRoot.x * 0.045 + sin(vRoot.y * 0.031) * 1.7) * 0.5 + sin(vRoot.y * 0.052 + vRoot.x * 0.013) * 0.5;
  vec3 field = mix(baseColor, tipColor, 0.62) * (1.0 + meadow * 0.12) + vec3(0.07, 0.06, -0.02) * max(meadow, 0.0);
  float calm = smoothstep(28.0, 96.0, vDist) * 0.42 * (1.0 - petal);
  color = mix(color, field * light, calm);
  color = mix(color, mix(field * light, groundColor, 0.35), vEdge * (1.0 - petal) * 0.85);
  float fogAmount = 1.0 - exp(-vDist * fogDensity);
  gl_FragColor = vec4(clamp(mix(color, fogColor, fogAmount), 0.0, 1.0), 1.0);
}
`;

const SHAFT_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform vec3 cameraPos;
uniform float time;
varying vec2 vUv;
varying float vFade;
void main(void) {
  #include<instancesVertex>
  vec4 worldPos = finalWorld * vec4(position, 1.0);
  vec3 root = finalWorld[3].xyz;
  float dist = distance(root, cameraPos);
  vec3 view = (root - cameraPos) / max(dist, 0.0001);
  float level = 1.0 - smoothstep(0.3, 0.55, view.y * -1.0);
  vFade = smoothstep(4.0, 12.0, dist) * (1.0 - smoothstep(30.0, 45.0, dist)) * level * (0.75 + 0.25 * sin(time * 0.4 + root.x));
  vUv = uv;
  gl_Position = viewProjection * worldPos;
}
`;

const SHAFT_FRAGMENT = `
precision highp float;
uniform vec3 shaftColor;
varying vec2 vUv;
varying float vFade;
void main(void) {
  float across = sin(3.14159 * vUv.x);
  float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
  float a = across * across * along * vFade * 0.16;
  gl_FragColor = vec4(shaftColor * a, a);
}
`;

interface GrassTickerEntry {
  readonly material: ShaderMaterial;
  readonly withFog: boolean;
}

interface GrassSceneTicker {
  readonly entries: Set<GrassTickerEntry>;
  readonly startedAt: number;
  readonly observer: Observer<Scene>;
}

const GRASS_TICKERS = new WeakMap<Scene, GrassSceneTicker>();

function trackFrame(scene: Scene, material: ShaderMaterial, withFog: boolean): void {
  let ticker = GRASS_TICKERS.get(scene);
  if (!ticker) {
    const entries = new Set<GrassTickerEntry>();
    const startedAt = performance.now();
    const observer = scene.onBeforeRenderObservable.add(() => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const camera = scene.activeCamera;
      const focus =
        camera instanceof TargetCamera ? camera.getTarget() : (camera?.globalPosition ?? null);
      const fogDensity = scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0;
      stepGrassWind(scene, Date.now());
      for (const entry of entries) {
        entry.material.setFloat('time', elapsedSec);
        if (camera) entry.material.setVector3('cameraPos', camera.globalPosition);
        if (entry.withFog) {
          applyGrassWind(scene, entry.material);
          if (focus) entry.material.setVector3('focusPos', focus);
          entry.material.setColor3('fogColor', scene.fogColor);
          entry.material.setFloat('fogDensity', fogDensity);
        }
      }
    });
    ticker = { entries, startedAt, observer };
    GRASS_TICKERS.set(scene, ticker);
  }
  const entry: GrassTickerEntry = { material, withFog };
  ticker.entries.add(entry);
  material.onDisposeObservable.addOnce(() => {
    const active = GRASS_TICKERS.get(scene);
    if (!active) return;
    active.entries.delete(entry);
    if (active.entries.size === 0) {
      scene.onBeforeRenderObservable.remove(active.observer);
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
      'fogDensity',
      'groundColor',
    ],
  });
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  material.setVector3('sunDirection', new Vector3(x, y, z).normalize());
  material.setColor3('baseColor', Color3.FromHexString(GRASS_LOOK.BASE));
  material.setColor3('tipColor', Color3.FromHexString(GRASS_LOOK.TIP));
  material.setColor3('groundColor', Color3.FromHexString(GRASS_LOOK.GROUND));
  material.setVector4('fade', new Vector4(...options.fade));
  material.setVector3('focusPos', Vector3.Zero());
  material.setFloat('edgeBlend', options.edgeBlend ? 1 : 0);
  setGrassWindBend(material, 0, 0);
  material.setVector2('cameraFade', new Vector2(...(options.cameraFade ?? [-2, -1])));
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
