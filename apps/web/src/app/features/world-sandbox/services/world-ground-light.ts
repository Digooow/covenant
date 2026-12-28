import { Color3 } from '@babylonjs/core/Maths/math.color';
import { type Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { Light } from '@babylonjs/core/Lights/light';
import type { Effect } from '@babylonjs/core/Materials/effect';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Scene } from '@babylonjs/core/scene';

/**
 * Tudo que muda a cor do chão depois da tinta: a luz do céu, a do sol, a sombra das nuvens e o
 * ajuste de cor da tela. Grama e plantas fazem a mesma conta com estes números; quando faltava um
 * deles, a grama densa em volta do herói ficava mais clara que o chão e desenhava a borda dela.
 */
export interface GroundLight {
  readonly fill: Color3;
  readonly key: Color3;
  /** Luz em chão plano, já limitada a 1 como no material do terreno. */
  readonly flat: Color3;
  /** O `cloudShadow` do terreno. */
  readonly cloud: Vector4;
  /** Lado da planta que o sol acende, no plano do chão. */
  readonly sun: Vector4;
  readonly screen: Vector4;
  readonly tone: Vector4;
  readonly neutral: Vector4;
  readonly positive: Vector4;
  readonly negative: Vector4;
  /** Sobe quando algum número muda: quem já enviou esta versão não envia de novo. */
  version: number;
  signature: string;
}

const LIGHTS = new WeakMap<Scene, GroundLight>();

export function groundLightOf(scene: Scene): GroundLight {
  const known = LIGHTS.get(scene);
  if (known) return known;
  const fresh: GroundLight = {
    fill: Color3.Black(),
    key: Color3.White(),
    flat: Color3.White(),
    cloud: new Vector4(0, 0, 0, 0),
    sun: new Vector4(0.6, 0.6, 0, 0),
    screen: new Vector4(0, 0, 0, 0),
    tone: new Vector4(1, 0, 0, 0),
    neutral: new Vector4(1, 1, 1, 1),
    positive: new Vector4(0, 0, 0, 0),
    negative: new Vector4(0, 0, 0, 0),
    version: 0,
    signature: '',
  };
  LIGHTS.set(scene, fresh);
  return fresh;
}

const ACES = ImageProcessingConfiguration.TONEMAPPING_ACES;

const NO_CURVES: Readonly<Record<string, readonly [number, number, number, number]>> = {
  vCameraColorCurveNeutral: [1, 1, 1, 1],
  vCameraColorCurvePositive: [0, 0, 0, 0],
  vCameraColorCurveNegative: [0, 0, 0, 0],
};

/** Os números que o Babylon envia ao chão para o ajuste de tela, lidos na mesma função dele. */
function recordScreenUniforms(scene: Scene): (name: string) => Vector4 {
  const seen = new Map<string, Vector4>();
  const keep = (name: string, x: number, y = 0, z = 0, w = 0) => {
    seen.set(name, new Vector4(x, y, z, w));
  };
  const recorder = {
    getEngine: () => scene.getEngine(),
    setFloat: keep,
    setFloat2: keep,
    setFloat4: keep,
  };
  scene.imageProcessingConfiguration.bind(recorder as unknown as Effect);
  return (name) => seen.get(name) ?? new Vector4(...(NO_CURVES[name] ?? [0, 0, 0, 0]));
}

function readScreenLook(scene: Scene, out: GroundLight): void {
  const look = scene.imageProcessingConfiguration;
  const read = recordScreenUniforms(scene);
  const pixel = read('vInverseScreenSize');
  const vignette = read('vignetteSettings1');
  const aces = look.toneMappingEnabled && look.toneMappingType === ACES;
  out.screen.set(pixel.x, pixel.y, vignette.x, vignette.y);
  out.tone.set(look.exposure, look.contrast - 1, read('vignetteSettings2').w, aces ? 1 : 0);
  out.neutral.copyFrom(read('vCameraColorCurveNeutral'));
  out.positive.copyFrom(read('vCameraColorCurvePositive'));
  out.negative.copyFrom(read('vCameraColorCurveNegative'));
}

/** Com o sol a pino a sombra quase some, mas o lado segue o mesmo: o campo nunca fica chapado. */
const MIN_SIDE_LIGHT = 0.7;

function aimAtSun({ x, z }: Vector3, out: Vector4): void {
  const flat = Math.hypot(x, z);
  if (flat < 1e-4) return;
  const side = Math.max(MIN_SIDE_LIGHT, Math.min(1, flat)) / flat;
  out.set(-x * side, -z * side, 0, 0);
}

const isSun = (light: Light): light is DirectionalLight => light.name === 'world-sun';

function readLights(
  hemi: Light | undefined,
  sun: DirectionalLight | undefined,
  out: GroundLight,
): void {
  if (hemi) hemi.diffuse.scaleToRef(hemi.intensity, out.fill);
  if (sun) {
    sun.diffuse.scaleToRef(sun.intensity, out.key);
    aimAtSun(sun.direction, out.sun);
  }
  const up = sun ? Math.max(0, -sun.direction.y) : 1;
  const lit = (sky: number, key: number) => Math.min(1, sky + key * up);
  out.flat.set(lit(out.fill.r, out.key.r), lit(out.fill.g, out.key.g), lit(out.fill.b, out.key.b));
}

/** Lê as luzes e a tela uma vez por quadro; sem mudança, só compara e sai. */
export function syncGroundLight(scene: Scene): GroundLight {
  const out = groundLightOf(scene);
  const hemi = scene.lights.find(({ name }) => name === 'world-hemi');
  const sun = scene.lights.find((light): light is DirectionalLight => isSun(light));
  const engine = scene.getEngine();
  const look = scene.imageProcessingConfiguration;
  const signature = [
    hemi?.intensity,
    hemi?.diffuse.toHexString(),
    sun?.intensity,
    sun?.direction.x,
    sun?.direction.y,
    sun?.direction.z,
    out.cloud.x,
    out.cloud.y,
    out.cloud.z,
    out.cloud.w,
    engine.getRenderWidth(),
    engine.getRenderHeight(),
    look?.contrast,
    look?.exposure,
    look?.vignetteWeight,
    look?.toneMappingEnabled,
  ].join('|');
  if (signature === out.signature) return out;
  out.signature = signature;
  out.version += 1;
  readLights(hemi, sun, out);
  if (look) readScreenLook(scene, out);
  return out;
}

export const GROUND_LIGHT_UNIFORMS = [
  'groundFill',
  'groundKey',
  'groundCloud',
  'groundSun',
  'screenArea',
  'screenTone',
  'screenNeutral',
  'screenPositive',
  'screenNegative',
] as const;

/** Envia a luz do chão ao material só quando ela mudou desde o último envio. */
export function followGroundLight(scene: Scene, material: ShaderMaterial): () => void {
  let sent = -1;
  return () => {
    const light = groundLightOf(scene);
    if (light.version === sent) return;
    applyGroundLight(material, light);
    sent = light.version;
  };
}

function applyGroundLight(material: ShaderMaterial, light: GroundLight): void {
  material.setColor3('groundFill', light.fill);
  material.setColor3('groundKey', light.key);
  material.setVector4('groundCloud', light.cloud);
  material.setVector4('groundSun', light.sun);
  material.setVector4('screenArea', light.screen);
  material.setVector4('screenTone', light.tone);
  material.setVector4('screenNeutral', light.neutral);
  material.setVector4('screenPositive', light.positive);
  material.setVector4('screenNegative', light.negative);
}

/** O `applyImageProcessing` do Babylon para uma cor já em gama, com as cinco parcelas do jogo. */
export const SCREEN_LOOK_GLSL = `uniform vec4 groundCloud;
uniform vec4 groundSun;
uniform vec4 screenArea;
uniform vec4 screenTone;
uniform vec4 screenNeutral;
uniform vec4 screenPositive;
uniform vec4 screenNegative;
vec3 screenFilmCurve(vec3 light) {
  vec3 c = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * light;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.432951) + 0.238081);
  return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
}
vec3 screenLook(vec3 painted) {
  vec2 at = (gl_FragCoord.xy * screenArea.xy * 2.0 - 1.0) * screenArea.zw;
  float vignette = pow(dot(at, at) + 1.0, screenTone.z);
  vec3 c = pow(max(painted, vec3(0.0)), vec3(2.2)) * screenTone.x * vignette;
  if (screenTone.w > 0.5) c = screenFilmCurve(c);
  c = clamp(pow(c, vec3(1.0 / 2.2)), 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), screenTone.y);
  float luma = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  vec2 curve = clamp(vec2(luma * 3.0 - 1.5, luma * -3.0 + 1.5), vec2(0.0), vec2(1.0));
  vec4 grade = screenNeutral + curve.x * screenPositive - curve.y * screenNegative;
  c *= grade.rgb;
  return mix(vec3(luma), c, grade.a);
}`;
