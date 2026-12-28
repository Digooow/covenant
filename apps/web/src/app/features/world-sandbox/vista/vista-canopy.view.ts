import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  ATMOSPHERE_FOG_GLSL,
  ATMOSPHERE_FOG_TOKEN,
  ATMOSPHERE_FOG_UNIFORMS,
} from '../services/world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from '../services/world-curvature.model';
import { followGroundLight } from '../services/world-ground-light';
import { NOISE_LUT_VALUE, NOISE_SAMPLER, groundNoiseOf } from '../services/world-ground-tone';
import horizonData from '../services/world-horizon-forest.data.json';
import type { FarImpostorBatch } from '../services/world-horizon-forest.model';
import { type HorizonImpostorSystem, createRealMask } from '../services/world-horizon-forest.view';
import { buildCanopyGeometry, splitCanopyBatch } from './vista-canopy.model';
import { VISTA_LEAF_GLSL } from './vista-palette';
import vista from './vista-shaders.data.json';
import { withVistaCloudShadow } from './vista-shaders';
import { type TreeShadeMap, treeShadeMapOf } from './vista-tree-shade.view';

const SHADER_NAME = 'covenantVistaCanopy';

/** Gomos em volta e na altura da copa: a dos ladrilhos vizinhos é mais redonda que a do horizonte. */
const CANOPY_DETAIL = { NEAR: [10, 7], FAR: [7, 5], NEAR_BATCH_SPAN_M: 700 } as const;

const UNIFORMS = [
  'world',
  'viewProjection',
  'cameraPos',
  'realMaskWindow',
  'skyTint',
  'sunDirection',
  'planetCurve',
  'groundCloud',
  ...ATMOSPHERE_FOG_UNIFORMS,
];

function registerCanopyShader(): void {
  Effect.ShadersStore[`${SHADER_NAME}VertexShader`] ??= vista.treeVertex
    .join('\n')
    .replace('__PINE_CELL__', String(horizonData.pineCell))
    .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
    .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  Effect.ShadersStore[`${SHADER_NAME}FragmentShader`] ??= withVistaCloudShadow(
    vista.treeFragment.join('\n'),
    NOISE_LUT_VALUE,
  )
    .replace('__LEAF_LIGHT__', VISTA_LEAF_GLSL.light)
    .replace('__LEAF_DEEP__', VISTA_LEAF_GLSL.deep);
}

function createCanopyMaterial(scene: Scene): ShaderMaterial {
  registerCanopyShader();
  const material = new ShaderMaterial(SHADER_NAME, scene, SHADER_NAME, {
    attributes: ['position', 'normal', 'color', 'impostorMeta', 'impostorChunk'],
    uniforms: UNIFORMS,
    samplers: ['realMask', NOISE_SAMPLER],
  });
  material.setTexture(NOISE_SAMPLER, groundNoiseOf(scene));
  material.setColor3('skyTint', Color3.White());
  material.setVector3('sunDirection', new Vector3(0, -1, 0));
  material.setVector3('cameraPos', Vector3.Zero());
  updateShaderPlanetCurve(scene, material, new Vector4());
  material.backFaceCulling = true;
  material.freeze();
  return material;
}

function canopyVertexData([around, rows]: readonly [number, number]): VertexData {
  const geometry = buildCanopyGeometry(around, rows);
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.colors = geometry.colors;
  data.indices = geometry.indices;
  return data;
}

function fillCanopies(mesh: Mesh, trees: FarImpostorBatch, curvaturePadM: number): void {
  mesh.thinInstanceSetBuffer('matrix', trees.matrices, 16, true);
  mesh.thinInstanceSetBuffer('impostorMeta', trees.meta, 4, true);
  mesh.thinInstanceSetBuffer('impostorChunk', trees.chunks, 4, true);
  const min = new Vector3(trees.min[0], trees.min[1] - curvaturePadM, trees.min[2]);
  mesh.setBoundingInfo(new BoundingInfo(min, new Vector3(...trees.max)));
  mesh.doNotSyncBoundingInfo = true;
}

interface CanopyTile {
  readonly holder: Mesh;
  cover: Mesh | null;
  canopy: Mesh | null;
}

interface CanopyKit {
  readonly scene: Scene;
  readonly material: ShaderMaterial;
  readonly shade: TreeShadeMap;
  readonly near: VertexData;
  readonly far: VertexData;
}

function openTile(kit: CanopyKit, id: string): CanopyTile {
  const holder = new Mesh(`world-vista-${id}`, kit.scene);
  holder.onDisposeObservable.addOnce(() => kit.shade.put(holder, null));
  return { holder, cover: null, canopy: null };
}

function drawTrees(
  kit: CanopyKit,
  tile: CanopyTile,
  trees: FarImpostorBatch | null,
  curvaturePadM: number,
): void {
  tile.canopy?.dispose();
  tile.canopy = null;
  kit.shade.put(tile.holder, trees);
  if (!trees) return;
  const isNear = trees.max[0] - trees.min[0] < CANOPY_DETAIL.NEAR_BATCH_SPAN_M;
  const mesh = new Mesh(`${tile.holder.name}-copas`, kit.scene);
  (isNear ? kit.near : kit.far).applyToMesh(mesh);
  mesh.material = kit.material;
  mesh.isPickable = false;
  fillCanopies(mesh, trees, curvaturePadM);
  mesh.freezeWorldMatrix();
  mesh.parent = tile.holder;
  tile.canopy = mesh;
}

function followFrame(scene: Scene, material: ShaderMaterial): { readonly dispose: () => void } {
  const curve = new Vector4();
  const followGround = followGroundLight(scene, material);
  const observer = scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera?.globalPosition;
    if (eye) material.setVector3('cameraPos', eye);
    updateShaderPlanetCurve(scene, material, curve);
    followGround();
  });
  return { dispose: () => scene.onBeforeRenderObservable.remove(observer) };
}

/**
 * Árvores do horizonte em 3D no lugar dos cartazes cruzados, com a mesma posição, tamanho e
 * espécie. Capim, arbustos e flores de longe continuam no sistema de sempre (`cover`).
 */
export function createVistaCanopies(
  scene: Scene,
  cover: HorizonImpostorSystem,
): HorizonImpostorSystem {
  const material = createCanopyMaterial(scene);
  const mask = createRealMask(scene, material);
  const kit: CanopyKit = {
    scene,
    material,
    shade: treeShadeMapOf(scene),
    near: canopyVertexData(CANOPY_DETAIL.NEAR),
    far: canopyVertexData(CANOPY_DETAIL.FAR),
  };
  const tiles = new WeakMap<Mesh, CanopyTile>();
  const frame = followFrame(scene, material);
  return {
    sync: (prev, id, batch, curvaturePadM = 0) => {
      if (!batch || batch.count === 0) {
        prev?.dispose();
        return null;
      }
      const tile = (prev && tiles.get(prev)) ?? openTile(kit, id);
      tiles.set(tile.holder, tile);
      const split = splitCanopyBatch(batch);
      tile.cover = cover.sync(tile.cover, id, split.cover, curvaturePadM);
      if (tile.cover) tile.cover.parent = tile.holder;
      drawTrees(kit, tile, split.trees, curvaturePadM);
      return tile.holder;
    },
    setRealCoverage: (center, drawn) => {
      const list = [...drawn];
      cover.setRealCoverage(center, list);
      mask.update(center, list);
    },
    dispose: () => {
      frame.dispose();
      material.dispose(false, false);
      mask.texture.dispose();
      cover.dispose();
    },
  };
}
