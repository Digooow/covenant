import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Engine } from '@babylonjs/core/Engines/engine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateDisc } from '@babylonjs/core/Meshes/Builders/discBuilder';
import { DracoCompression } from '@babylonjs/core/Meshes/Compression/dracoCompression';
import { DracoDecoder } from '@babylonjs/core/Meshes/Compression/dracoDecoder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';

export interface StageHologramPalette {
  readonly primary: number;
  readonly secondary: number;
  readonly accent: number;
}

let dracoConfigured = false;

const BEAM_VERTEX_SHADER = `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  uniform mat4 worldViewProjection;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = worldViewProjection * vec4(position, 1.0);
  }
`;

export function ensureSelfHostedDraco(): void {
  if (dracoConfigured) return;
  dracoConfigured = true;
  const decoderConfig = {
    wasmUrl: '/assets/draco/draco_wasm_wrapper_gltf.js',
    wasmBinaryUrl: '/assets/draco/draco_decoder_gltf.wasm',
    fallbackUrl: '/assets/draco/draco_decoder_gltf.js',
  };
  DracoDecoder.DefaultConfiguration = { ...DracoDecoder.DefaultConfiguration, ...decoderConfig };
  DracoCompression.Configuration = { decoder: { ...decoderConfig } };
}

export function color3FromHexInt(hex: number): Color3 {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return new Color3(r, g, b);
}

export function createBabylonStageAndCamera(canvas: HTMLCanvasElement, tier: HardwareTier) {
  ensureSelfHostedDraco();
  const engine = new Engine(canvas, tier === 'ultra', {
    preserveDrawingBuffer: false,
    stencil: false,
    audioEngine: false,
    doNotHandleContextLost: false,
    powerPreference: tier === 'ultra' ? 'high-performance' : 'default',
  });
  const pixelRatio = Math.min(globalThis.devicePixelRatio || 1, tier === 'ultra' ? 2 : 1.5);
  engine.setHardwareScalingLevel(1 / pixelRatio);

  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0, 0, 0, 0);
  scene.imageProcessingConfiguration.toneMappingEnabled = true;
  scene.imageProcessingConfiguration.toneMappingType =
    ImageProcessingConfiguration.TONEMAPPING_ACES;
  scene.imageProcessingConfiguration.exposure = 1.12;

  const camera = new FreeCamera('stage-camera', new Vector3(0, 0.85, 3.65), scene);
  camera.fov = (38 * Math.PI) / 180;
  camera.minZ = 0.1;
  camera.maxZ = 40;
  camera.setTarget(new Vector3(0, 0.14, 0));

  return { engine, scene, camera };
}

export function addBabylonStageLights(
  scene: Scene,
  primaryColor: number,
  style: 'pavilion' | 'hologram' = 'hologram',
): PointLight {
  const isPavilion = style === 'pavilion';
  const hemi = new HemisphericLight('stage-hemi', new Vector3(0, 1, 0), scene);
  hemi.diffuse = color3FromHexInt(isPavilion ? 0xfff8eb : 0xe0f2fe);
  hemi.groundColor = color3FromHexInt(isPavilion ? 0x57534e : 0x1e293b);
  hemi.intensity = isPavilion ? 1.15 : 1.25;

  const keyLight = new DirectionalLight('stage-key', new Vector3(-2.5, -4, -3).normalize(), scene);
  keyLight.diffuse = isPavilion ? color3FromHexInt(0xfff1d6) : Color3.White();
  keyLight.intensity = isPavilion ? 1.8 : 1.65;

  const fillLight = new DirectionalLight(
    'stage-fill',
    new Vector3(2.5, -2, 2.5).normalize(),
    scene,
  );
  fillLight.diffuse = color3FromHexInt(isPavilion ? 0xdbeafe : 0xbae6fd);
  fillLight.intensity = isPavilion ? 0.65 : 0.7;

  const rimLight = new PointLight('stage-rim', new Vector3(0, -0.35, 1.2), scene);
  rimLight.diffuse = color3FromHexInt(primaryColor);
  rimLight.intensity = isPavilion ? 0.85 : 2.4;
  rimLight.range = 8;
  return rimLight;
}

const SHADOW_FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vUv;
  void main() {
    float dist = length(vUv - vec2(0.5)) * 2.0;
    float alpha = 0.34 * (1.0 - smoothstep(0.15, 1.0, dist));
    gl_FragColor = vec4(0.06, 0.07, 0.1, alpha);
  }
`;

export function createPavilionContactShadow(scene: Scene): Mesh {
  const mat = new ShaderMaterial(
    'pavilion-shadow-shader',
    scene,
    { vertexSource: BEAM_VERTEX_SHADER, fragmentSource: SHADOW_FRAGMENT_SHADER },
    { attributes: ['position', 'uv'], uniforms: ['worldViewProjection'], needAlphaBlending: true },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  const disc = CreateDisc('pavilion-contact-shadow', { radius: 0.44, tessellation: 32 }, scene);
  disc.rotation.x = Math.PI / 2;
  disc.position.y = -0.655;
  disc.material = mat;
  return disc;
}

export function resizeBabylonCanvas(
  canvas: HTMLCanvasElement,
  engine: Engine,
  minHeight = 200,
): void {
  const parent = canvas.parentElement;
  if (canvas.clientWidth === 0 || canvas.clientHeight === 0) {
    const width = Math.max(220, parent?.clientWidth || 320);
    const height = Math.max(minHeight, parent?.clientHeight || 260);
    const dpr = 1 / Math.max(engine.getHardwareScalingLevel(), 0.25);
    const scaledWidth = Math.round(width * dpr);
    const scaledHeight = Math.round(height * dpr);
    if (canvas.width !== scaledWidth || canvas.height !== scaledHeight) {
      canvas.width = scaledWidth;
      canvas.height = scaledHeight;
    }
  }
  engine.resize();
}

export function disposeBabylonStage(scene: Scene, engine: Engine): void {
  scene.dispose();
  engine.dispose();
}
