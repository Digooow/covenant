import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { WORLD_LIGHTING } from './world-sandbox-terrain';

export const GRASS_LOOK = {
  BASE: '#2d6a1b',
  TIP: '#a4cc4c',
  GROUND: '#6a9c40',
  SHAFT: '#ffedad',
} as const;

export interface GrassMaterialOptions {
  readonly name: string;
  readonly fade: readonly [inStart: number, inEnd: number, outStart: number, outEnd: number];
  readonly edgeBlend: boolean;
  readonly flowerKit: boolean;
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
uniform vec4 fade;
uniform float edgeBlend;
varying float vHeight;
varying float vHead;
varying vec4 vTint;
varying vec3 vNormal;
varying float vDist;
varying float vEdge;
varying vec2 vRoot;
void main(void) {
  #include<instancesVertex>
  vec3 root = finalWorld[3].xyz;
  float dist = distance(root.xz, cameraPos.xz);
  float shrink = smoothstep(fade.x, fade.y, dist) * (1.0 - smoothstep(fade.z, fade.w, dist));
  vEdge = smoothstep(fade.z * 0.8, fade.w, dist) * edgeBlend;
  vec3 local = position;
  local.y *= shrink;
#ifdef FLOWER_KIT
  if (uv2.x > -0.5 && abs(uv2.x - tint.a) > 0.5) local = vec3(0.0);
#endif
  vec4 worldPos = finalWorld * vec4(local, 1.0);
  float h = uv.y;
  float gust = sin(time * 0.7 + root.x * 0.05 + root.z * 0.04) * 0.5 + 0.5;
  float phase = time * 2.1 + root.x * 0.35 + root.z * 0.27;
  float sway = h * h * (0.05 + gust * 0.14) * shrink;
  worldPos.x += sin(phase) * sway + gust * h * h * 0.06;
  worldPos.z += cos(phase * 0.8) * sway * 0.6;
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
  vec3 color = mix(blade, paint * (0.75 + h * 0.4), petal);
  float light = 0.86 + sun * 0.3 + h * h * 0.12;
  float ao = mix(0.8, 1.0, smoothstep(0.0, 0.5, h));
  color *= light * mix(ao, 1.0, petal);
  float meadow = sin(vRoot.x * 0.045 + sin(vRoot.y * 0.031) * 1.7) * 0.5 + sin(vRoot.y * 0.052 + vRoot.x * 0.013) * 0.5;
  vec3 field = mix(baseColor, tipColor, 0.7) * (1.0 + meadow * 0.12) + vec3(0.07, 0.06, -0.02) * max(meadow, 0.0);
  float calm = smoothstep(6.0, 40.0, vDist) * 0.65 * (1.0 - petal);
  color = mix(color, field * light, calm);
  color = mix(color, groundColor, vEdge * (1.0 - petal) * 0.85);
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

function trackFrame(scene: Scene, material: ShaderMaterial, perFrame: () => void): void {
  const startedAt = performance.now();
  const observer = scene.onBeforeRenderObservable.add(() => {
    material.setFloat('time', (performance.now() - startedAt) / 1000);
    const camera = scene.activeCamera;
    if (camera) material.setVector3('cameraPos', camera.globalPosition);
    perFrame();
  });
  material.onDisposeObservable.addOnce(() => scene.onBeforeRenderObservable.remove(observer));
}

export function createGrassMaterial(scene: Scene, options: GrassMaterialOptions): ShaderMaterial {
  const material = new ShaderMaterial(
    options.name,
    scene,
    { vertexSource: GRASS_VERTEX, fragmentSource: GRASS_FRAGMENT },
    {
      attributes: ['position', 'normal', 'uv', 'tint', ...(options.flowerKit ? ['uv2'] : [])],
      defines: options.flowerKit ? ['#define FLOWER_KIT'] : [],
      uniforms: [
        'world',
        'viewProjection',
        'time',
        'cameraPos',
        'fade',
        'edgeBlend',
        'baseColor',
        'tipColor',
        'sunDirection',
        'fogColor',
        'fogDensity',
        'groundColor',
      ],
    },
  );
  const [x, y, z] = WORLD_LIGHTING.KEY_DIRECTION;
  material.setVector3('sunDirection', new Vector3(x, y, z).normalize());
  material.setColor3('baseColor', Color3.FromHexString(GRASS_LOOK.BASE));
  material.setColor3('tipColor', Color3.FromHexString(GRASS_LOOK.TIP));
  material.setColor3('groundColor', Color3.FromHexString(GRASS_LOOK.GROUND));
  material.setVector4('fade', new Vector4(...options.fade));
  material.setFloat('edgeBlend', options.edgeBlend ? 1 : 0);
  material.backFaceCulling = false;
  trackFrame(scene, material, () => {
    material.setColor3('fogColor', scene.fogColor);
    material.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  });
  return material;
}

export function createLightShaftMaterial(scene: Scene): ShaderMaterial {
  const material = new ShaderMaterial(
    'world-light-shaft',
    scene,
    { vertexSource: SHAFT_VERTEX, fragmentSource: SHAFT_FRAGMENT },
    {
      attributes: ['position', 'uv'],
      uniforms: ['world', 'viewProjection', 'cameraPos', 'time', 'shaftColor'],
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  material.setColor3('shaftColor', Color3.FromHexString(GRASS_LOOK.SHAFT));
  trackFrame(scene, material, () => undefined);
  return material;
}
