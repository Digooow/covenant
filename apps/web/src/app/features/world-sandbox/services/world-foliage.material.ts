import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Effect } from '@babylonjs/core/Materials/effect';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Observer } from '@babylonjs/core/Misc/observable';
import { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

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

export const FOLIAGE_WIND = {
  SPEED: 1.6,
  AMPLITUDE_M: 0.06,
  SPATIAL_FREQUENCY: 0.35,
  ALPHA_CUTOFF: 0.28,
} as const;

export const PAINTED_TREE_LOOK = {
  WIND_SHARE: 0.35,
  SHADE_FLOOR: 0.56,
  SUN_GAIN: 0.58,
  SHADOW_LIFT_GAMMA: 0.92,
  TINT_SPREAD: 0.14,
} as const;

const NO_DISTANCE_FADE = new Vector2(1_000_000, 1_000_010);

const NEUTRAL_PALETTE: FoliagePalette = { shadow: 0xffffff, mid: 0xffffff, light: 0xffffff };

export const FOLIAGE_SIGHT = {
  CLEAR_INNER_M: 2,
  CLEAR_OUTER_M: 2.8,
  CAMERA_INNER_M: 1.5,
  CAMERA_OUTER_M: 2.5,
} as const;

const FOLIAGE_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
#include<instancesDeclaration>
uniform mat4 viewProjection;
uniform float time;
uniform float heightM;
uniform vec3 wind;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;
varying float vOuter;
varying vec3 vWorld;
varying vec3 vTint;
varying vec2 vInstXZ;
uniform float tintSpread;
void main(void) {
  #include<instancesVertex>
  vec2 seed = finalWorld[3].xz;
  vInstXZ = seed;
  float hue = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  float lum = fract(sin(dot(seed, vec2(39.3468, 11.135))) * 24634.6345) - 0.5;
  vTint = vec3(1.0 + hue * tintSpread * 0.6, 1.0, 1.0 - hue * tintSpread * 0.6) * (1.0 + lum * tintSpread);
  float height = clamp(position.y / heightM, 0.0, 1.0);
  vec4 worldPos = finalWorld * vec4(position, 1.0);
  float phase = time * wind.x + (worldPos.x + worldPos.z) * wind.z;
  float sway = wind.y * height * height;
  worldPos.x += sin(phase) * sway;
  worldPos.z += cos(phase * 0.8) * sway * 0.6;
  vWorld = worldPos.xyz;
  vUv = uv;
  vNormal = normalize(mat3(finalWorld) * normal);
  vHeight = height;
  vOuter = clamp(length(position.xz) / (heightM * 0.4), 0.0, 1.0);
  gl_Position = viewProjection * worldPos;
}
`;

const FOLIAGE_FRAGMENT = `
precision highp float;
uniform sampler2D leafTexture;
uniform vec3 shadowColor;
uniform vec3 midColor;
uniform vec3 lightColor;
uniform vec3 sunDirection;
uniform float alphaCutoff;
uniform float detail;
uniform vec3 cameraPos;
uniform vec3 focusPos;
uniform vec4 sight;
uniform vec2 fadeRange;
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec3 painted;
varying vec3 vTint;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;
varying float vOuter;
varying vec3 vWorld;
varying vec2 vInstXZ;
float sightKeep() {
  vec3 seg = focusPos - cameraPos;
  float along = dot(vWorld - cameraPos, seg) / max(dot(seg, seg), 0.0001);
  float offAxis = distance(vWorld, cameraPos + seg * clamp(along, 0.0, 1.0));
  float beside = along >= 0.98 ? 1.0 : smoothstep(sight.x, sight.y, offAxis);
  float near = smoothstep(sight.z, sight.w, distance(vWorld, cameraPos));
  return min(beside, near);
}
void main(void) {
  vec4 leaf = texture2D(leafTexture, vUv);
  if (leaf.a < alphaCutoff) discard;
  float distFade = 1.0 - smoothstep(fadeRange.x, fadeRange.y, distance(vInstXZ, focusPos.xz));
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dither > min(sightKeep(), distFade)) discard;
  vec3 normal = normalize(vNormal);
  if (!gl_FrontFacing) normal = -normal;
  float camDist = distance(vWorld, cameraPos);
  float fogAmount = 1.0 - exp(-camDist * fogDensity);
  if (painted.x > 0.5) {
    vec3 lifted = pow(max(leaf.rgb, vec3(0.001)), vec3(${PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA}));
    float hemi = normal.y * 0.5 + 0.5;
    float canopyAo = mix(0.68, 1.04, smoothstep(0.12, 0.78, vHeight)) * mix(0.84, 1.02, vOuter);
    vec3 ambient = mix(vec3(0.68, 0.78, 0.84), vec3(0.96, 1.0, 1.05), hemi) * canopyAo;
    float wrapSun = clamp((dot(normal, -sunDirection) + 0.4) / 1.4, 0.0, 1.0);
    float rimSun = pow(clamp(dot(normal, -sunDirection), 0.0, 1.0), 2.5) * smoothstep(0.35, 0.95, vHeight) * 0.16;
    vec3 lit = lifted * vTint * (ambient * painted.y + vec3(1.12, 1.05, 0.9) * (wrapSun * painted.z + rimSun));
    gl_FragColor = vec4(clamp(mix(lit, fogColor, fogAmount), 0.0, 1.0), 1.0);
    return;
  }
  float sun = dot(normal, -sunDirection) * 0.5 + 0.5;
  float tone = clamp(vHeight * 0.45 + sun * 0.5 + vOuter * 0.35 - 0.2, 0.0, 1.0);
  vec3 color = tone < 0.5
    ? mix(shadowColor, midColor, tone * 2.0)
    : mix(midColor, lightColor, (tone - 0.5) * 2.0);
  float luma = dot(leaf.rgb, vec3(0.3333));
  color *= mix(1.0, 0.75 + luma * 0.9, detail);
  gl_FragColor = vec4(clamp(mix(color, fogColor, fogAmount), 0.0, 1.0), 1.0);
}
`;

const FOLIAGE_SHADER_NAME = 'covenantFoliage';

function ensureFoliageShaderRegistered(): void {
  const vs = `${FOLIAGE_SHADER_NAME}VertexShader`;
  const fs = `${FOLIAGE_SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) Effect.ShadersStore[vs] = FOLIAGE_VERTEX;
  if (!Effect.ShadersStore[fs]) Effect.ShadersStore[fs] = FOLIAGE_FRAGMENT;
}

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
  readonly observer: Observer<Scene>;
}

const FOLIAGE_TICKERS = new WeakMap<Scene, FoliageSceneTicker>();

function registerFoliageTicker(scene: Scene, material: ShaderMaterial): void {
  let ticker = FOLIAGE_TICKERS.get(scene);
  if (!ticker) {
    const materials = new Set<ShaderMaterial>();
    const startedAt = performance.now();
    const observer = scene.onBeforeRenderObservable.add(() => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const camera = scene.activeCamera;
      const eye = camera?.globalPosition ?? null;
      const focus = camera instanceof TargetCamera ? camera.getTarget() : eye;
      const fogDensity = scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0;
      for (const entry of materials) {
        entry.setFloat('time', elapsedSec);
        entry.setColor3('fogColor', scene.fogColor);
        entry.setFloat('fogDensity', fogDensity);
        if (eye && focus) {
          entry.setVector3('cameraPos', eye);
          entry.setVector3('focusPos', focus);
        }
      }
    });
    ticker = { materials, startedAt, observer };
    FOLIAGE_TICKERS.set(scene, ticker);
  }
  ticker.materials.add(material);
  material.onDisposeObservable.addOnce(() => {
    const active = FOLIAGE_TICKERS.get(scene);
    if (!active) return;
    active.materials.delete(material);
    if (active.materials.size === 0) {
      scene.onBeforeRenderObservable.remove(active.observer);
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
