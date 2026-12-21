import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';

export const PAINTED_TREE_LOOK = {
  WIND_SHARE: 0.35,
  SHADE_FLOOR: 0.56,
  SUN_GAIN: 0.58,
  SHADOW_LIFT_GAMMA: 0.92,
  TINT_SPREAD: 0.14,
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
  // Na borda do alcance cada planta some ou aparece inteira (sorteio por instância);
  // o pontilhado na tela deixava um contorno serrilhado nas árvores do fundo.
  float instRoll = fract(sin(dot(vInstXZ, vec2(27.619, 57.583))) * 43758.5453);
  if (instRoll > distFade) discard;
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dither > sightKeep()) discard;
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

export const FOLIAGE_SHADER_NAME = 'covenantFoliage';

export function ensureFoliageShaderRegistered(): void {
  const vs = `${FOLIAGE_SHADER_NAME}VertexShader`;
  const fs = `${FOLIAGE_SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) Effect.ShadersStore[vs] = FOLIAGE_VERTEX;
  if (!Effect.ShadersStore[fs]) Effect.ShadersStore[fs] = FOLIAGE_FRAGMENT;
}
