import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import {
  type RegionChunk,
  type WorldMapLayout,
  type WorldRegionSpec,
  regionChunkFrame,
} from '@covenant/shared';
import { ATMOSPHERE_FOG_GLSL, ATMOSPHERE_FOG_TOKEN } from './world-atmosphere.shaders';
import { PLANET_CURVE_GLSL_DROP, updateShaderPlanetCurve } from './world-curvature.model';
import { PAINTED_TREE_LOOK } from './world-foliage.shader';
import { leafShellSpecFor } from './world-leaf-shell.model';
import type { NatureModel } from './world-nature-kit.catalog';
import {
  type LightLevel,
  type RegionBatch,
  type RegionCarpet,
  type RegionFarPlan,
  REGION_FAR_BANDS,
  RegionMask,
  setSlotStanding,
} from './world-region-far.model';
import shaders from './world-region-shaders.data.json';

/** `covenantRegionTree` muda de cor com a estação como as copas de perto (`world-season-tint`). */
export const REGION_SHADER = {
  TREE: 'covenantRegionTree',
  STONE: 'covenantRegionStone',
  CARPET: 'covenantRegionCarpet',
} as const;

/** Ambiente e sol das plantas baixas e das pedras, medidos contra as de perto. */
const LOW_PLANT_LIGHT = { AMBIENT: 0.62, SUN: 0.62 } as const;
const STONE_LIGHT = { AMBIENT: 0.62, SUN: 0.5 } as const;
/** Expoente da cor e clareada das sombras: a copa como na de perto, a pedra só volta da luz linear. */
const LEAF_TONE = { GAMMA: PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA, LIFT: 0.18 } as const;
const STONE_TONE = { GAMMA: 0.4545, LIFT: 0 } as const;
const BYTE = 255;

export interface RegionFarView {
  readonly setDrawn: (chunks: Iterable<RegionChunk>) => void;
  readonly setStanding: (objectId: string, standing: boolean) => void;
  /** Triângulos por nível leve e do tapete, para o relatório. */
  readonly triangles: () => number;
  readonly dispose: () => void;
}

export function registerRegionShader(
  name: string,
  source: { vertex: string[]; fragment: string[] },
): void {
  Effect.ShadersStore[`${name}VertexShader`] ??= source.vertex
    .join('\n')
    .replace(ATMOSPHERE_FOG_TOKEN, ATMOSPHERE_FOG_GLSL)
    .replace('__PLANET_CURVE_GLSL__', PLANET_CURVE_GLSL_DROP);
  Effect.ShadersStore[`${name}FragmentShader`] ??= source.fragment.join('\n');
}

export interface RegionMaterialContext {
  readonly scene: Scene;
  readonly mask: RawTexture;
  readonly region: Pick<WorldRegionSpec, 'chunksX' | 'chunksZ'>;
  readonly materials: ShaderMaterial[];
}

interface FarContext extends RegionMaterialContext {
  readonly region: WorldRegionSpec;
  readonly meshes: Mesh[];
}

export function createRegionMaterial(
  ctx: RegionMaterialContext,
  shader: string,
  source: { attributes: string[]; uniforms: string[] },
  name: string,
  light: readonly [number, number],
): ShaderMaterial {
  const material = new ShaderMaterial(name, ctx.scene, shader, {
    attributes: source.attributes,
    uniforms: source.uniforms,
    samplers: ['regionMask'],
  });
  material.setTexture('regionMask', ctx.mask);
  material.setVector2('regionSize', new Vector2(ctx.region.chunksX, ctx.region.chunksZ));
  material.setVector3('cameraPos', Vector3.Zero());
  material.setVector3('sunDirection', new Vector3(0, -1, 0));
  material.setColor3('skyTint', Color3.White());
  material.setVector2('light', new Vector2(light[0], light[1]));
  updateShaderPlanetCurve(ctx.scene, material, new Vector4());
  ctx.materials.push(material);
  return material;
}

export function levelGeometry(level: LightLevel, heightM: number): VertexData {
  const data = new VertexData();
  data.positions = level.positions.map((value) => value * heightM);
  data.normals = [...level.normals];
  data.colors = level.colors.map((value, index) => (index % 4 === 3 ? value : value / BYTE));
  data.indices = [...level.indices];
  return data;
}

function boundsOf(batch: Pick<RegionBatch, 'min' | 'max'>): BoundingInfo {
  return new BoundingInfo(Vector3.FromArray([...batch.min]), Vector3.FromArray([...batch.max]));
}

/** Shader e luz da casca leve, medidos contra o modelo de perto. */
export function lightShellLook(
  model: NatureModel,
  leafy: boolean,
): { readonly shader: string; readonly light: readonly [number, number] } {
  // As folhas de perto (cachos) não levam o ganho do modelo.
  const gain = leafShellSpecFor(model.file) ? 1 : (model.albedoGain ?? 1);
  if (!leafy) return { shader: REGION_SHADER.STONE, light: [STONE_LIGHT.AMBIENT, STONE_LIGHT.SUN] };
  return {
    shader: REGION_SHADER.TREE,
    light: [PAINTED_TREE_LOOK.SHADE_FLOOR * gain, PAINTED_TREE_LOOK.SUN_GAIN * gain],
  };
}

/** Faixa de distância (m), tom e altura de uma casca leve. */
export function dressLightShell(
  material: ShaderMaterial,
  model: NatureModel,
  leafy: boolean,
  band: readonly [number, number],
): void {
  material.setVector2('band', new Vector2(band[0], band[1]));
  const tone = leafy ? LEAF_TONE : STONE_TONE;
  material.setVector2('tone', new Vector2(tone.GAMMA, tone.LIFT));
  material.setFloat('modelHeight', model.heightM);
  material.backFaceCulling = false;
}

function levelMaterial(ctx: FarContext, batch: RegionBatch, level: number): ShaderMaterial {
  const { model, entry } = batch;
  const name = `${model.file}-leve-${level}`;
  const existing = ctx.materials.find((material) => material.name === name);
  if (existing) return existing;
  const { shader, light } = lightShellLook(model, entry.leafy);
  const material = createRegionMaterial(ctx, shader, shaders.tree, name, light);
  const bands = entry.leafy ? REGION_FAR_BANDS.tree : REGION_FAR_BANDS.stone;
  dressLightShell(material, model, entry.leafy, [bands[level] ?? 0, bands[level + 1] ?? 0]);
  return material;
}

/** Uma malha por nível, todas com a mesma lista: cada árvore escolhe o nível pela distância dela. */
function createBatchMeshes(ctx: FarContext, batch: RegionBatch): readonly Mesh[] {
  return batch.entry.levels.map((level, index) => {
    const mesh = new Mesh(`world-region-${batch.model.file}-${index}`, ctx.scene);
    levelGeometry(level, batch.model.heightM).applyToMesh(mesh);
    mesh.material = levelMaterial(ctx, batch, index);
    mesh.isPickable = false;
    mesh.doNotSyncBoundingInfo = true;
    mesh.thinInstanceSetBuffer('matrix', batch.matrices, 16, true);
    mesh.thinInstanceSetBuffer('regionMeta', batch.meta, 4, false);
    mesh.setBoundingInfo(boundsOf(batch));
    mesh.freezeWorldMatrix();
    ctx.meshes.push(mesh);
    return mesh;
  });
}

function createCarpetMesh(ctx: FarContext, layout: WorldMapLayout, carpet: RegionCarpet): void {
  const mesh = new Mesh('world-region-tapete', ctx.scene);
  const data = new VertexData();
  data.positions = carpet.positions;
  data.normals = carpet.normals;
  data.colors = carpet.colors;
  data.indices = carpet.indices;
  data.applyToMesh(mesh);
  mesh.setVerticesBuffer(
    new VertexBuffer(ctx.scene.getEngine(), carpet.plants, 'plants', false, false, 4),
  );
  const material = createRegionMaterial(
    ctx,
    REGION_SHADER.CARPET,
    shaders.carpet,
    'regiao-tapete',
    [LOW_PLANT_LIGHT.AMBIENT, LOW_PLANT_LIGHT.SUN],
  );
  const { sizeX, sizeZ } = regionChunkFrame(layout);
  const { originCx, originCz } = ctx.region;
  material.setVector4('regionFrame', new Vector4(originCx * sizeX, originCz * sizeZ, sizeX, sizeZ));
  material.backFaceCulling = false;
  material.transparencyMode = Material.MATERIAL_ALPHABLEND;
  material.needAlphaBlending = () => true;
  material.disableDepthWrite = true;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  ctx.meshes.push(mesh);
}

function createMaskTexture(scene: Scene, region: WorldRegionSpec, mask: RegionMask): RawTexture {
  const texture = new RawTexture(
    mask.data,
    region.chunksX,
    region.chunksZ,
    Constants.TEXTUREFORMAT_R,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  return texture;
}

/** Leva a câmera e a curva do planeta aos materiais das versões leves. */
export function syncRegionCamera(
  scene: Scene,
  materials: Iterable<ShaderMaterial>,
  scratch: Vector4,
): void {
  const eye = scene.activeCamera?.globalPosition;
  if (!eye) return;
  for (const material of materials) {
    material.setVector3('cameraPos', eye);
    updateShaderPlanetCurve(scene, material, scratch);
  }
}

/** Liga a câmera, a curva do planeta e a troca dos pedaços a cada quadro. */
function startTicker(ctx: FarContext, mask: RegionMask): () => void {
  const curve = new Vector4();
  let last = performance.now();
  const observer = ctx.scene.onBeforeRenderObservable.add(() => {
    const now = performance.now();
    if (mask.step(now - last)) ctx.mask.update(mask.data);
    last = now;
    syncRegionCamera(ctx.scene, ctx.materials, curve);
  });
  return () => ctx.scene.onBeforeRenderObservable.remove(observer);
}

export function createRegionFarView(
  scene: Scene,
  layout: WorldMapLayout,
  region: WorldRegionSpec,
  plan: RegionFarPlan,
  carpet: RegionCarpet,
  /** Falso quando a placa desenha as árvores e pedras da região (doc 41): aqui fica só o tapete. */
  drawsObjects = true,
): RegionFarView {
  registerRegionShader(REGION_SHADER.TREE, shaders.tree);
  registerRegionShader(REGION_SHADER.STONE, shaders.tree);
  registerRegionShader(REGION_SHADER.CARPET, shaders.carpet);
  const mask = new RegionMask(region);
  const ctx: FarContext = {
    scene,
    region,
    mask: createMaskTexture(scene, region, mask),
    materials: [],
    meshes: [],
  };
  const meshesOf = new Map(
    (drawsObjects ? plan.batches : []).map(
      (batch) => [batch, createBatchMeshes(ctx, batch)] as const,
    ),
  );
  createCarpetMesh(ctx, layout, carpet);
  const stopTicker = startTicker(ctx, mask);
  return {
    setDrawn: (chunks) => mask.setDrawn(chunks),
    setStanding: (objectId, standing) => {
      const slot = plan.slots.get(objectId);
      if (!slot || !setSlotStanding(slot, standing)) return;
      for (const mesh of meshesOf.get(slot.batch) ?? [])
        mesh.thinInstanceBufferUpdated('regionMeta');
    },
    triangles: () =>
      ctx.meshes.reduce(
        (sum, mesh) => sum + (mesh.getTotalIndices() / 3) * Math.max(1, mesh.thinInstanceCount),
        0,
      ),
    dispose: () => {
      stopTicker();
      for (const mesh of ctx.meshes) mesh.dispose();
      for (const material of ctx.materials) material.dispose();
      ctx.mask.dispose();
    },
  };
}
