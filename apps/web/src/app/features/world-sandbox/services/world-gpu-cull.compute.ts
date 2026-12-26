import { StorageBuffer } from '@babylonjs/core/Buffers/storageBuffer';
import { ComputeShader } from '@babylonjs/core/Compute/computeShader.pure';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { WebGPUEngine } from '@babylonjs/core/Engines/webgpuEngine';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

export const GPU_CULL_WORKGROUP_SIZE = 64;
const FRUSTUM_PLANE_COUNT = 6;
const SPHERE_STRIDE_FLOATS = 4;

/**
 * Compute Shader WGSL para frustum + distância culling massivo de esferas envolventes na GPU.
 * Entrada: `spheres` (`vec4<f32>` = `[cx, cy, cz, radius]`).
 * Saída: `visibility` (`array<u32>`, `1` visível, `0` fora do frustum ou além de `maxDistSq`).
 */
export const WORLD_GPU_CULL_WGSL = /* wgsl */ `
struct CullParams {
  planes: array<vec4<f32>, 6>,
  cameraAndMaxDistSq: vec4<f32>,
  instanceCount: u32,
};

@group(0) @binding(0) var<uniform> params: CullParams;
@group(0) @binding(1) var<storage, read> spheres: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> visibility: array<u32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) globalId: vec3<u32>) {
  let idx = globalId.x;
  if (idx >= params.instanceCount) {
    return;
  }
  let sphere = spheres[idx];
  let center = sphere.xyz;
  let radius = sphere.w;
  let delta = center - params.cameraAndMaxDistSq.xyz;
  let distSq = dot(delta, delta);
  if (distSq > params.cameraAndMaxDistSq.w) {
    visibility[idx] = 0u;
    return;
  }
  for (var p = 0u; p < 6u; p = p + 1u) {
    let plane = params.planes[p];
    if (dot(plane.xyz, center) + plane.w < -radius) {
      visibility[idx] = 0u;
      return;
    }
  }
  visibility[idx] = 1u;
}
`;

export interface FrustumCameraInput {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly maxDistSq: number;
}

/**
 * Avaliação CPU equivalente ao shader WGSL `WORLD_GPU_CULL_WGSL` (fallback WebGL2 e testes).
 * `planes` tem 24 floats (6 × `[nx, ny, nz, d]` com normal apontando para dentro).
 */
export function evaluateSpheresAgainstFrustum(
  spheres: Float32Array,
  planes: Float32Array,
  camera: FrustumCameraInput,
  outMask: Uint32Array,
): number {
  const count = Math.min(outMask.length, Math.floor(spheres.length / SPHERE_STRIDE_FLOATS));
  let visible = 0;
  for (let i = 0; i < count; i += 1) {
    const base = i * SPHERE_STRIDE_FLOATS;
    const cx = spheres[base] ?? 0;
    const cy = spheres[base + 1] ?? 0;
    const cz = spheres[base + 2] ?? 0;
    const radius = spheres[base + 3] ?? 0;
    const dx = cx - camera.x;
    const dy = cy - camera.y;
    const dz = cz - camera.z;
    if (dx * dx + dy * dy + dz * dz > camera.maxDistSq) {
      outMask[i] = 0;
      continue;
    }
    let inside = 1;
    for (let p = 0; p < FRUSTUM_PLANE_COUNT; p += 1) {
      const pBase = p * 4;
      const dist =
        (planes[pBase] ?? 0) * cx +
        (planes[pBase + 1] ?? 0) * cy +
        (planes[pBase + 2] ?? 0) * cz +
        (planes[pBase + 3] ?? 0);
      if (dist < -radius) {
        inside = 0;
        break;
      }
    }
    outMask[i] = inside;
    visible += inside;
  }
  return visible;
}

export interface WorldGpuCuller {
  readonly maxInstances: number;
  readonly updateSpheres: (spheres: Float32Array) => void;
  readonly dispatch: (
    planes: Float32Array,
    camera: FrustumCameraInput,
    instanceCount: number,
  ) => void;
  readonly readVisibility: (instanceCount: number) => Promise<Uint32Array>;
  readonly dispose: () => void;
}

export function supportsWebGpuCompute(engine: AbstractEngine): boolean {
  if (!engine.isWebGPU) return false;
  const caps = engine.getCaps() as { readonly supportComputeShaders?: boolean };
  return Boolean(caps.supportComputeShaders);
}

function createCullResources(webgpuEngine: WebGPUEngine, safeMax: number) {
  const sphereBuffer = new StorageBuffer(
    webgpuEngine,
    safeMax * SPHERE_STRIDE_FLOATS * Float32Array.BYTES_PER_ELEMENT,
    Constants.BUFFER_CREATIONFLAG_READWRITE,
    'world-cull-spheres',
  );
  const visibilityBuffer = new StorageBuffer(
    webgpuEngine,
    safeMax * Uint32Array.BYTES_PER_ELEMENT,
    Constants.BUFFER_CREATIONFLAG_READWRITE | Constants.BUFFER_CREATIONFLAG_READ,
    'world-cull-visibility',
  );
  const paramsBuffer = new UniformBuffer(webgpuEngine, undefined, true, 'world-cull-params');
  paramsBuffer.addUniform('planes', 24);
  paramsBuffer.addUniform('cameraAndMaxDistSq', 4);
  paramsBuffer.addUniform('instanceCount', 1);
  const shader = new ComputeShader(
    'world-gpu-cull',
    webgpuEngine,
    { computeSource: WORLD_GPU_CULL_WGSL },
    {
      bindingsMapping: {
        params: { group: 0, binding: 0 },
        spheres: { group: 0, binding: 1 },
        visibility: { group: 0, binding: 2 },
      },
    },
  );
  shader.setUniformBuffer('params', paramsBuffer);
  shader.setStorageBuffer('spheres', sphereBuffer);
  shader.setStorageBuffer('visibility', visibilityBuffer);
  return { sphereBuffer, visibilityBuffer, paramsBuffer, shader };
}

export function buildRegionGpuCuller(
  webgpuEngine: WebGPUEngine,
  maxInstances: number,
): WorldGpuCuller {
  const safeMax = Math.floor(maxInstances);
  const { sphereBuffer, visibilityBuffer, paramsBuffer, shader } = createCullResources(
    webgpuEngine,
    safeMax,
  );
  const cameraScratch = new Float32Array(4);
  const countScratch = new Uint32Array(1);
  return {
    maxInstances: safeMax,
    updateSpheres: (spheres) => sphereBuffer.update(spheres),
    dispatch: (planes, camera, instanceCount) => {
      const clamped = Math.min(safeMax, Math.max(0, Math.floor(instanceCount)));
      if (clamped === 0) return;
      cameraScratch.set([camera.x, camera.y, camera.z, camera.maxDistSq]);
      countScratch[0] = clamped;
      paramsBuffer.updateFloatArray('planes', planes);
      paramsBuffer.updateFloatArray('cameraAndMaxDistSq', cameraScratch);
      paramsBuffer.updateUIntArray('instanceCount', countScratch);
      paramsBuffer.update();
      void shader.dispatchWhenReady(Math.ceil(clamped / GPU_CULL_WORKGROUP_SIZE), 1, 1);
    },
    readVisibility: async (instanceCount) => {
      const clamped = Math.min(safeMax, Math.max(0, Math.floor(instanceCount)));
      const target = new Uint32Array(clamped);
      if (clamped === 0) return target;
      const raw = await visibilityBuffer.read(
        0,
        clamped * Uint32Array.BYTES_PER_ELEMENT,
        target,
        false,
      );
      return raw instanceof Uint32Array ? raw : target;
    },
    dispose: () => {
      paramsBuffer.dispose();
      sphereBuffer.dispose();
      visibilityBuffer.dispose();
    },
  };
}

/**
 * Cria o culler WGSL quando o motor suporta compute shaders WebGPU.
 * Em WebGL2, `NullEngine` ou SwiftShader retorna `null` com custo zero.
 */
export function createWorldGpuCuller(
  engine: AbstractEngine,
  maxInstances: number,
): WorldGpuCuller | null {
  if (!supportsWebGpuCompute(engine) || maxInstances <= 0) return null;
  return buildRegionGpuCuller(engine as WebGPUEngine, maxInstances);
}
