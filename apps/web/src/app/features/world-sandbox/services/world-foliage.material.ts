import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import type { Scene } from '@babylonjs/core/scene';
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
  SHADE_FLOOR: 1.15,
  SUN_GAIN: 0.45,
  TINT_SPREAD: 0.16,
} as const;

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
uniform float tintSpread;
void main(void) {
  #include<instancesVertex>
  vec2 seed = finalWorld[3].xz;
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
uniform vec3 painted;
varying vec3 vTint;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;
varying float vOuter;
varying vec3 vWorld;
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
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dither > sightKeep()) discard;
  vec3 normal = normalize(vNormal);
  if (!gl_FrontFacing) normal = -normal;
  float sun = dot(normal, -sunDirection) * 0.5 + 0.5;
  if (painted.x > 0.5) {
    gl_FragColor = vec4(leaf.rgb * vTint * (painted.y + sun * painted.z), 1.0);
    return;
  }
  float tone = clamp(vHeight * 0.45 + sun * 0.5 + vOuter * 0.35 - 0.2, 0.0, 1.0);
  vec3 color = tone < 0.5
    ? mix(shadowColor, midColor, tone * 2.0)
    : mix(midColor, lightColor, (tone - 0.5) * 2.0);
  float luma = dot(leaf.rgb, vec3(0.3333));
  color *= mix(1.0, 0.75 + luma * 0.9, detail);
  gl_FragColor = vec4(color, 1.0);
}
`;

export function createFoliageMaterial(
  scene: Scene,
  name: string,
  leafTexture: BaseTexture | null,
  palette: FoliagePalette,
  heightM: number,
  detail = 0,
): ShaderMaterial {
  const material = new ShaderMaterial(
    name,
    scene,
    { vertexSource: FOLIAGE_VERTEX, fragmentSource: FOLIAGE_FRAGMENT },
    {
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
        'painted',
        'tintSpread',
      ],
      samplers: ['leafTexture'],
    },
  );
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
  material.setVector3('painted', Vector3.Zero());
  material.setFloat('tintSpread', 0);
  material.backFaceCulling = false;
  const startedAt = performance.now();
  const ticker = scene.onBeforeRenderObservable.add(() => {
    material.setFloat('time', (performance.now() - startedAt) / 1000);
    bindSight(material, scene.activeCamera);
  });
  material.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(ticker));
  return material;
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

const SIGHT_BAND = new Vector4(
  FOLIAGE_SIGHT.CLEAR_INNER_M,
  FOLIAGE_SIGHT.CLEAR_OUTER_M,
  FOLIAGE_SIGHT.CAMERA_INNER_M,
  FOLIAGE_SIGHT.CAMERA_OUTER_M,
);

function bindSight(material: ShaderMaterial, camera: Camera | null): void {
  if (!camera) return;
  const eye = camera.globalPosition;
  material.setVector3('cameraPos', eye);
  material.setVector3('focusPos', camera instanceof TargetCamera ? camera.getTarget() : eye);
}
