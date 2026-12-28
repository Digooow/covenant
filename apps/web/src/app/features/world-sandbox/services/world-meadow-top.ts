import { Constants } from '@babylonjs/core/Engines/constants';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Capinzal visto de cima. A cor do chão gramado só tinha manchas borradas, e de longe a grama e o
 * trigo terminam nessa cor: voando, o campo virava tinta lisa (Rodrigo, 2026-12-28). A textura traz o
 * claro e escuro das folhas e o lado para onde cada tufo se inclina, então o sol acende um lado e
 * escurece o outro. Terreno e grama leem no mesmo ponto do mundo, e nada disso depende do herói.
 */
const MEADOW_URL = '/assets/game/textures/campo/tex_campo_de-cima.webp';
export const MEADOW_SAMPLER = 'meadowTop';
/** Um ponto cinza: se o arquivo não vier, o campo fica sem folhas, e não quadriculado. */
const PLAIN_FIELD =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNoaGgAAAMEAYF1LgG8AAAAAElFTkSuQmCC';
const TEXTURE_PX = 512;
const ANISOTROPY = 8;

const SCENE_MEADOW = new WeakMap<Scene, Texture>();

export function meadowTextureOf(scene: Scene): Texture {
  const known = SCENE_MEADOW.get(scene);
  if (known) return known;
  const sharpness = Texture.TRILINEAR_SAMPLINGMODE;
  const texture = new Texture(MEADOW_URL, scene, false, false, sharpness, null, () => {
    texture.updateURL(PLAIN_FIELD);
  });
  texture.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
  texture.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = ANISOTROPY;
  texture.gammaSpace = false;
  SCENE_MEADOW.set(scene, texture);
  return texture;
}

/**
 * Três tamanhos da mesma textura, cada um girado e na sua faixa de distância da câmera: de perto as
 * folhas, no voo os tufos, lá de cima as moitas. Assim sempre há detalhe do tamanho certo na tela.
 */
const MEADOW_GLSL = `vec3 meadowLayer(vec2 p, vec2 turn, float tileM, float dist) {
  vec2 q = vec2(p.x * turn.x + p.y * turn.y, -p.x * turn.y + p.y * turn.x) / tileM;
  vec3 s = __MEADOW_READ__ - 0.5;
  return vec3(s.x, s.y * turn.x - s.z * turn.y, s.y * turn.y + s.z * turn.x);
}
vec3 meadowLight(vec2 p, float dry, float dist, vec2 sun) {
  vec3 leaf = meadowLayer(p, vec2(1.0, 0.0), 17.0, dist) * (1.0 - smoothstep(70.0, 210.0, dist));
  vec3 tuft = meadowLayer(p, vec2(0.8, 0.6), 71.0, dist) * smoothstep(20.0, 110.0, dist) * (1.0 - smoothstep(420.0, 1100.0, dist));
  vec3 clump = meadowLayer(p, vec2(0.28, 0.96), 283.0, dist) * smoothstep(150.0, 520.0, dist) * (1.0 - smoothstep(2200.0, 5200.0, dist));
  vec3 field = leaf + tuft + clump;
  float relief = (field.x * 1.7 + dot(field.yz, sun) * 1.5) * mix(1.0, 0.58, smoothstep(240.0, 700.0, dist));
  float gold = smoothstep(0.3, 0.8, dry);
  vec3 lit = mix(vec3(1.24, 1.20, 1.22), vec3(1.16, 1.13, 1.22), gold);
  vec3 shaded = mix(vec3(0.62, 0.70, 0.78), vec3(0.70, 0.65, 0.64), gold);
  return mix(vec3(1.0), lit, clamp(relief * 1.1, 0.0, 1.0)) * mix(vec3(1.0), shaded, clamp(relief * -1.1, 0.0, 1.0));
}`;

/** No terreno a placa escolhe a nitidez pelo pixel, com filtro anisotrópico para o chão deitado. */
export const TERRAIN_MEADOW_GLSL = MEADOW_GLSL.replace(
  '__MEADOW_READ__',
  `texture2D(${MEADOW_SAMPLER}, q).rgb`,
);

/** Na lâmina, quase em pé, o pixel não serve de medida: a nitidez sai da distância. */
export const BLADE_MEADOW_GLSL = `uniform sampler2D ${MEADOW_SAMPLER};
${MEADOW_GLSL.replace(
  '__MEADOW_READ__',
  `textureLod(${MEADOW_SAMPLER}, q, max(0.0, log2(dist * 0.0009 * ${TEXTURE_PX}.0 / tileM))).rgb`,
)}`;
