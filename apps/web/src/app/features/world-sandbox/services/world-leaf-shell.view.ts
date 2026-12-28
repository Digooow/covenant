import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { createPaintedFoliageMaterial } from './world-foliage.material';
import {
  LEAF_SHELL_ATLAS_URL,
  LEAF_SHELL_RULES,
  LEAF_SHELL_SUFFIX,
  type LeafShellSpec,
  type ShellGeometry,
  buildLeafShellGeometry,
  leafShellCells,
  leafShellSpecFor,
  leafShellSpin,
  leafShellTier,
  shellSeed,
} from './world-leaf-shell.model';
import type { TreeFileTier } from './world-scenery-detail.model';

export type LeafAtlasLoader = (url: string, scene: Scene) => Texture;

const loadLeafAtlas: LeafAtlasLoader = (url, scene) => {
  ensureSelfHostedKtx2();
  return new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
};

const ATLAS_CACHE = new WeakMap<Scene, Texture>();

/** Um atlas por cena; se o kit anterior foi descartado (textura junto), carrega de novo. */
function sharedAtlas(scene: Scene, loader: LeafAtlasLoader): Texture {
  const cached = ATLAS_CACHE.get(scene);
  if (cached?.getInternalTexture()) return cached;
  const atlas = loader(LEAF_SHELL_ATLAS_URL, scene);
  atlas.anisotropicFilteringLevel = 4;
  ATLAS_CACHE.set(scene, atlas);
  return atlas;
}

/** Textura do modelo: a do shader das árvores pintadas ou a albedo das plantas (PBR). */
function modelTextureOf(material: Material | null): BaseTexture | null {
  const first = material instanceof MultiMaterial ? material.subMaterials[0] : material;
  if (first instanceof PBRMaterial) return first.albedoTexture;
  if (!(first instanceof ShaderMaterial)) return null;
  const textures = Reflect.get(first, '_textures') as Record<string, BaseTexture> | undefined;
  return textures?.['leafTexture'] ?? null;
}

interface ShellPlan {
  readonly spec: LeafShellSpec;
  readonly tier: TreeFileTier;
  readonly heightM: number;
  readonly albedoGain: number;
  readonly name: string;
  readonly sideOrientation: number;
}

function shellMesh(scene: Scene, plan: ShellPlan, geometry: ShellGeometry): Mesh {
  const mesh = new Mesh(`${plan.name}${LEAF_SHELL_SUFFIX}`, scene);
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.uvs2 = geometry.uvs2;
  data.indices = geometry.indices;
  data.applyToMesh(mesh);
  mesh.sideOrientation = plan.sideOrientation;
  return mesh;
}

function shellMaterial(
  scene: Scene,
  plan: ShellPlan,
  tint: BaseTexture,
  loader: LeafAtlasLoader,
): ShaderMaterial {
  const material = createPaintedFoliageMaterial(
    scene,
    `${plan.name}${LEAF_SHELL_SUFFIX}`,
    sharedAtlas(scene, loader),
    plan.heightM,
    plan.albedoGain,
    { shell: true },
  );
  const tierSize = leafShellTier(plan.tier).size;
  material.setTexture('tintTexture', tint);
  material.setVector4(
    'shellCard',
    new Vector4(
      plan.spec.cardM * tierSize,
      LEAF_SHELL_RULES.jitter,
      leafShellSpin(plan.spec),
      plan.spec.face,
    ),
  );
  material.setVector4('shellCells', new Vector4(...leafShellCells(plan.spec)));
  return material;
}

/** A malha do modelo precisa de `uv2` para juntar com os cachos (mesmos atributos). */
function ensureUv2(mesh: Mesh): void {
  if (mesh.isVerticesDataPresent(VertexBuffer.UV2Kind)) return;
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (uvs) mesh.setVerticesData(VertexBuffer.UV2Kind, Float32Array.from(uvs), false, 2);
}

/**
 * Junta os cachos de folhas ao template de um modelo com copa (`world-leaf-shell.data.json`).
 * O template já está de pé e na altura do modelo; devolve o template novo (o antigo some).
 */
export function attachLeafShell(
  scene: Scene,
  template: Mesh,
  [file, tier, heightM, albedoGain = 1]: readonly [string, TreeFileTier, number, number?],
  loader: LeafAtlasLoader = loadLeafAtlas,
): Mesh {
  const spec = leafShellSpecFor(file);
  const tint = modelTextureOf(template.material);
  const positions = template.getVerticesData(VertexBuffer.PositionKind);
  const normals = template.getVerticesData(VertexBuffer.NormalKind);
  const uvs = template.getVerticesData(VertexBuffer.UVKind);
  const indices = template.getIndices();
  if (!spec || !tint || !positions || !normals || !uvs || !indices) return template;
  const plan: ShellPlan = {
    spec,
    tier,
    heightM,
    albedoGain,
    name: template.name,
    sideOrientation: template.sideOrientation,
  };
  const geometry = buildLeafShellGeometry({ positions, normals, uvs, indices }, heightM, spec, {
    count: Math.round(spec.count * leafShellTier(tier).count),
    litter: Math.round(spec.litter * leafShellTier(tier).count),
    cardM: spec.cardM * leafShellTier(tier).size,
    seed: shellSeed(`${file}:${tier}`),
  });
  if (geometry.indices.length === 0) return template;
  const shell = shellMesh(scene, plan, geometry);
  shell.material = shellMaterial(scene, plan, tint, loader);
  ensureUv2(template);
  const merged = Mesh.MergeMeshes([template, shell], true, true, undefined, false, true);
  if (!merged) throw new Error(`Folhagem não juntou com ${template.name}.`);
  return merged;
}
