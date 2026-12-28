import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import type { DataBuffer } from '@babylonjs/core/Buffers/dataBuffer';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import type { FarImpostorBatch } from './world-far-terrain.model';
import { GRASS_LOOK } from './world-grass.material';
import { GROUND_LIGHT_UNIFORMS, followGroundLight } from './world-ground-light';
import { NOISE_SAMPLER, groundNoiseOf, withGroundTone } from './world-ground-tone';
import type { ChunkKey } from './world-hex-chunk.model';
import data from './world-horizon-forest.data.json';
import {
  checkSceneFogChanged,
  createCameraUniformCache,
  createSceneFogCache,
  diffCameraUniforms,
} from './world-wind.model';
import { createSingleChannelTexture } from './world-red-texture';

const SHADER_NAME = 'covenantHorizonTree';
/** Janela de pedaços (lado) em volta do herói onde se sabe se a árvore de verdade já está na tela. */
export const REAL_MASK_SIZE = 64;

export interface HorizonImpostorSystem {
  readonly sync: (
    prev: Mesh | null,
    id: string,
    batch: FarImpostorBatch | null | undefined,
    curvaturePadM?: number,
  ) => Mesh | null;
  /**
   * Pedaços cuja natureza de verdade já está desenhada: o cartaz desses pedaços
   * some no mesmo quadro, e nos outros continua, então nada surge do nada.
   */
  readonly setRealCoverage: (center: ChunkKey, drawn: Iterable<ChunkKey>) => void;
  readonly dispose: () => void;
}

function buildCrossedQuad(): VertexData {
  const s = -data.rules.SINK_SHARE;
  const vd = new VertexData();
  vd.positions = [
    -0.5,
    s,
    0,
    0.5,
    s,
    0,
    0.5,
    1,
    0,
    -0.5,
    1,
    0,
    0,
    s,
    -0.5,
    0,
    s,
    0.5,
    0,
    1,
    0.5,
    0,
    1,
    -0.5,
  ];
  vd.uvs = data.quadUvs;
  vd.indices = data.quadIndices;
  return vd;
}

const MIN_SCRATCH = new Vector3();
const MAX_SCRATCH = new Vector3();

interface SharedQuadGeometry {
  readonly posBuffer: Buffer;
  readonly uvBuffer: Buffer;
  readonly indexBuffer: DataBuffer;
  readonly ownerGeometry: Geometry;
  readonly vertices: number;
  readonly indexCount: number;
  readonly is32Bits: boolean;
}

function createSharedQuadGeometry(scene: Scene, vd: VertexData): SharedQuadGeometry {
  const engine = scene.getEngine();
  const positions =
    vd.positions instanceof Float32Array ? vd.positions : Float32Array.from(vd.positions ?? []);
  const uvs = vd.uvs instanceof Float32Array ? vd.uvs : Float32Array.from(vd.uvs ?? []);
  const indices = vd.indices ?? [];
  const vertices = positions.length / 3;
  const indexCount = indices.length;
  const is32Bits =
    indices instanceof Uint32Array || indices instanceof Int32Array || vertices > 65_535;
  const posBuffer = new Buffer(engine, positions, false, 3);
  const uvBuffer = new Buffer(engine, uvs, false, 2);
  const indexBuffer = engine.createIndexBuffer(indices);
  const ownerGeometry = new Geometry(Geometry.RandomId(), scene);
  ownerGeometry.setIndexBuffer(indexBuffer, vertices, indexCount, is32Bits);
  return { posBuffer, uvBuffer, indexBuffer, ownerGeometry, vertices, indexCount, is32Bits };
}

function attachSharedQuad(mesh: Mesh, scene: Scene, shared: SharedQuadGeometry): void {
  const geometry = new Geometry(Geometry.RandomId(), scene);
  geometry.setVerticesBuffer(
    shared.posBuffer.createVertexBuffer(VertexBuffer.PositionKind, 0, 3),
    shared.vertices,
  );
  geometry.setVerticesBuffer(
    shared.uvBuffer.createVertexBuffer(VertexBuffer.UVKind, 0, 2),
    shared.vertices,
  );
  shared.indexBuffer.references += 1;
  geometry.setIndexBuffer(shared.indexBuffer, shared.vertices, shared.indexCount, shared.is32Bits);
  geometry.applyToMesh(mesh);
}

function applyBatch(mesh: Mesh, batch: FarImpostorBatch, curvaturePadM = 0, isNew = true): void {
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_STANDARD;
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', batch.matrices, 16, true);
  mesh.thinInstanceSetBuffer('impostorMeta', batch.meta, 4, true);
  mesh.thinInstanceSetBuffer('impostorChunk', batch.chunks, 4, true);
  MIN_SCRATCH.set(batch.min[0], batch.min[1] - curvaturePadM, batch.min[2]);
  MAX_SCRATCH.set(batch.max[0], batch.max[1], batch.max[2]);
  if (isNew) {
    mesh.setBoundingInfo(new BoundingInfo(MIN_SCRATCH.clone(), MAX_SCRATCH.clone()));
  } else {
    mesh.getBoundingInfo().reConstruct(MIN_SCRATCH, MAX_SCRATCH);
  }
  if (!mesh.isWorldMatrixFrozen) mesh.freezeWorldMatrix();
}

interface RealMask {
  readonly texture: RawTexture;
  readonly update: (center: ChunkKey, drawn: Iterable<ChunkKey>) => void;
}

/** Textura de pedaços em volta do herói: 1 onde a natureza de verdade já está na tela. */
export function createRealMask(scene: Scene, mat: ShaderMaterial): RealMask {
  const maskData = new Uint8Array(REAL_MASK_SIZE * REAL_MASK_SIZE);
  const texture = createSingleChannelTexture(
    maskData,
    REAL_MASK_SIZE,
    scene,
    Texture.NEAREST_SAMPLINGMODE,
  );
  const maskWindow = new Vector4(0, 0, REAL_MASK_SIZE, 0);
  mat.setTexture('realMask', texture);
  mat.setVector4('realMaskWindow', maskWindow);
  return {
    texture,
    update: (center, drawn) => {
      const half = REAL_MASK_SIZE / 2;
      maskWindow.x = center.cx - half;
      maskWindow.y = center.cz - half;
      maskData.fill(0);
      for (const key of drawn) {
        const col = key.cx - maskWindow.x;
        const row = key.cz - maskWindow.y;
        if (col < 0 || row < 0 || col >= REAL_MASK_SIZE || row >= REAL_MASK_SIZE) continue;
        maskData[row * REAL_MASK_SIZE + col] = 255;
      }
      texture.update(maskData);
      mat.setVector4('realMaskWindow', maskWindow);
    },
  };
}

function registerHorizonShaders(): void {
  const vs = `${SHADER_NAME}VertexShader`;
  const fs = `${SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) {
    Effect.ShadersStore[vs] = data.vertexShader
      .join('\n')
      .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
      .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  }
  if (!Effect.ShadersStore[fs]) {
    Effect.ShadersStore[fs] = withGroundTone(
      data.fragmentShader.join('\n'),
      GRASS_LOOK.BASE,
      GRASS_LOOK.TIP,
    );
  }
}

/** O capim do horizonte termina no tom do chão, com a mesma luz e o mesmo ajuste de tela. */
function createHorizonMaterial(scene: Scene): ShaderMaterial {
  const mat = new ShaderMaterial(SHADER_NAME, scene, SHADER_NAME, {
    attributes: data.attributes,
    uniforms: [...data.uniforms, ...GROUND_LIGHT_UNIFORMS],
    samplers: ['atlasTex', 'realMask', NOISE_SAMPLER],
  });
  mat.setTexture(NOISE_SAMPLER, groundNoiseOf(scene));
  return mat;
}

export function createHorizonImpostorSystem(scene: Scene): HorizonImpostorSystem {
  ensureSelfHostedKtx2();
  registerHorizonShaders();
  const atlas = new Texture(data.atlas, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  atlas.hasAlpha = true;
  const mat = createHorizonMaterial(scene);
  const mask = createRealMask(scene, mat);
  const curveScratch = new Vector4();
  mat.setTexture('atlasTex', atlas);
  const followGround = followGroundLight(scene, mat);
  mat.setFloat('alphaCutoff', data.rules.ALPHA_CUTOFF);
  mat.setColor3('fogColor', scene.fogColor);
  mat.setColor3('skyTint', Color3.White());
  // Mesma luz das copas de perto (ambiente + sol), para o cartaz não mudar de cor na distância.
  mat.setVector3('sunDirection', new Vector3(0, -1, 0));
  mat.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  updateShaderPlanetCurve(scene, mat, curveScratch);
  mat.backFaceCulling = false;
  mat.freeze();
  const sharedQuad = createSharedQuadGeometry(scene, buildCrossedQuad());
  const fog = createSceneFogCache();
  const camCache = createCameraUniformCache();
  const obs = scene.onBeforeRenderObservable.add(() => {
    const cam = scene.activeCamera;
    const eye = cam?.globalPosition;
    const target = cam instanceof TargetCamera ? cam.getTarget() : eye;
    const diff = diffCameraUniforms(camCache, eye, target);
    if (eye && diff.eyeChanged) mat.setVector3('cameraPos', eye);
    if (target && diff.focusChanged) mat.setVector3('focusPos', target);
    if (diff.curveChanged) updateShaderPlanetCurve(scene, mat, curveScratch);
    followGround();
    const fd = checkSceneFogChanged(scene, fog);
    if (fd !== null) {
      mat.setColor3('fogColor', scene.fogColor);
      mat.setFloat('fogDensity', fd);
    }
  });
  return {
    sync: (prev, id, batch, curvaturePadM = 0) => {
      if (!batch || batch.count === 0) {
        prev?.dispose();
        return null;
      }
      const mesh = prev ?? new Mesh(`world-impostors-${id}`, scene);
      if (!prev) {
        attachSharedQuad(mesh, scene, sharedQuad);
        mesh.material = mat;
      }
      applyBatch(mesh, batch, curvaturePadM, !prev);
      return mesh;
    },
    setRealCoverage: mask.update,
    dispose: () => {
      scene.onBeforeRenderObservable.remove(obs);
      sharedQuad.posBuffer.dispose();
      sharedQuad.uvBuffer.dispose();
      sharedQuad.ownerGeometry.dispose();
      mat.dispose(false, false);
      atlas.dispose();
      mask.texture.dispose();
    },
  };
}
