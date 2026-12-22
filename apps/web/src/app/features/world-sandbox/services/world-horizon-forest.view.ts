import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { TargetCamera } from '@babylonjs/core/Cameras/targetCamera';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import type { FarImpostorBatch } from './world-far-terrain.model';
import data from './world-horizon-forest.data.json';
import {
  checkSceneFogChanged,
  createCameraUniformCache,
  createSceneFogCache,
  diffCameraUniforms,
} from './world-wind.model';

const SHADER_NAME = 'covenantHorizonTree';

export interface HorizonImpostorSystem {
  readonly sync: (
    prev: Mesh | null,
    id: string,
    batch: FarImpostorBatch | null | undefined,
    curvaturePadM?: number,
  ) => Mesh | null;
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

function applyBatch(mesh: Mesh, batch: FarImpostorBatch, curvaturePadM = 0): void {
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', batch.matrices, 16, true);
  mesh.thinInstanceSetBuffer('impostorMeta', batch.meta, 4, true);
  mesh.setBoundingInfo(
    new BoundingInfo(
      new Vector3(batch.min[0], batch.min[1] - curvaturePadM, batch.min[2]),
      new Vector3(batch.max[0], batch.max[1], batch.max[2]),
    ),
  );
  mesh.freezeWorldMatrix();
}

export function createHorizonImpostorSystem(scene: Scene, revealM: number): HorizonImpostorSystem {
  const vs = `${SHADER_NAME}VertexShader`;
  const fs = `${SHADER_NAME}FragmentShader`;
  if (!Effect.ShadersStore[vs]) {
    Effect.ShadersStore[vs] = data.vertexShader
      .join('\n')
      .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  }
  if (!Effect.ShadersStore[fs]) Effect.ShadersStore[fs] = data.fragmentShader.join('\n');
  const atlas = new Texture(data.atlas, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
  atlas.hasAlpha = true;
  const mat = new ShaderMaterial(SHADER_NAME, scene, SHADER_NAME, {
    attributes: data.attributes,
    uniforms: data.uniforms,
    samplers: ['atlasTex'],
  });
  const endM = Math.max(0, revealM - data.rules.INNER_FADE_OFFSET_M);
  const curveScratch = new Vector4();
  mat.setTexture('atlasTex', atlas);
  mat.setFloat('alphaCutoff', data.rules.ALPHA_CUTOFF);
  mat.setVector2('fadeRange', new Vector2(Math.max(0, endM - data.rules.INNER_FADE_WIDTH_M), endM));
  mat.setColor3('fogColor', scene.fogColor);
  mat.setColor3('skyTint', Color3.White());
  mat.setFloat('fogDensity', scene.fogMode === Scene.FOGMODE_EXP ? scene.fogDensity : 0);
  updateShaderPlanetCurve(scene, mat, curveScratch);
  mat.backFaceCulling = false;
  mat.freeze();
  const quad = buildCrossedQuad();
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
        quad.applyToMesh(mesh);
        mesh.material = mat;
      }
      applyBatch(mesh, batch, curvaturePadM);
      return mesh;
    },
    dispose: () => {
      scene.onBeforeRenderObservable.remove(obs);
      mat.dispose(false, false);
      atlas.dispose();
    },
  };
}
