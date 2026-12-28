import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { NatureModel } from '../services/world-nature-kit.catalog';
import { lightModelOf } from '../services/world-region-far.model';
import {
  type RegionMaterialContext,
  createRegionMaterial,
  dressLightShell,
  levelGeometry,
  lightShellLook,
  registerRegionShader,
  syncRegionCamera,
} from '../services/world-region-far.view';
import shaders from '../services/world-region-shaders.data.json';

/** A casca leve sem faixa de distância: quem escolhe a versão já é a placa. */
const ANY_DISTANCE = [0, 1e9] as const;
const GPU_SUFFIX = 'Placa';

/**
 * No lugar do atributo por cópia (pedaço, sorte, de pé), a sorte sai do lugar da árvore. O texto
 * entra depois do `#include`, quando `finalWorld` ainda não existe, mas só é usado dentro do `main`.
 */
const ROLL_FROM_PLACE =
  '#define regionMeta vec4(0.0, 0.0, fract(sin(dot(finalWorld[3].xz, vec2(12.9898, 78.233))) * 43758.5453), 1.0)';
const META_ATTRIBUTE = 'attribute vec4 regionMeta;';

const GPU_SOURCE = {
  attributes: shaders.tree.attributes.filter((name) => name !== 'regionMeta'),
  uniforms: shaders.tree.uniforms,
  vertex: shaders.tree.vertex.map((line) => (line === META_ATTRIBUTE ? ROLL_FROM_PLACE : line)),
  fragment: shaders.tree.fragment,
};

export interface GpuLightLevels {
  /** Cascas leves de um modelo (árvore ou pedra), ou nada se ele não tem. */
  readonly of: (model: NatureModel) => readonly Mesh[];
  readonly dispose: () => void;
}

/** Versões leves do doc 40 como modelos para a placa: a mesma forma, cor e luz. */
export function createGpuLightLevels(scene: Scene): GpuLightLevels {
  const uncovered = new Uint8Array(1);
  const context: RegionMaterialContext = {
    scene,
    region: { chunksX: 1, chunksZ: 1 },
    mask: new RawTexture(uncovered, 1, 1, Constants.TEXTUREFORMAT_R, scene, false),
    materials: [],
  };
  const built = new Map<NatureModel, readonly Mesh[]>();
  const curve = new Vector4();
  const observer = scene.onBeforeRenderObservable.add(() =>
    syncRegionCamera(scene, context.materials, curve),
  );
  const build = (model: NatureModel): readonly Mesh[] => {
    const entry = lightModelOf(model);
    if (!entry) return [];
    const material = lightMaterial(context, model, entry.leafy);
    return entry.levels.map((level, index) => {
      const mesh = new Mesh(`${model.file}-leve-${index}`, scene);
      levelGeometry(level, model.heightM).applyToMesh(mesh);
      mesh.material = material;
      mesh.isVisible = false;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      return mesh;
    });
  };
  return {
    of: (model) => {
      const meshes = built.get(model) ?? build(model);
      built.set(model, meshes);
      return meshes;
    },
    dispose: () => {
      scene.onBeforeRenderObservable.remove(observer);
      for (const meshes of built.values()) for (const mesh of meshes) mesh.dispose();
      for (const material of context.materials) material.dispose();
      context.mask.dispose();
    },
  };
}

function lightMaterial(
  context: RegionMaterialContext,
  model: NatureModel,
  leafy: boolean,
): ShaderMaterial {
  const look = lightShellLook(model, leafy);
  const shader = `${look.shader}${GPU_SUFFIX}`;
  registerRegionShader(shader, GPU_SOURCE);
  const material = createRegionMaterial(
    context,
    shader,
    GPU_SOURCE,
    `${model.file}-leve`,
    look.light,
  );
  dressLightShell(material, model, leafy, ANY_DISTANCE);
  return material;
}
