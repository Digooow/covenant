import type { SeasonWeights } from '@covenant/shared';
import type { Material } from '@babylonjs/core/Materials/material';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { createPaintedFoliageMaterial } from './world-foliage.material';
import type { TreeFileTier } from './world-scenery-detail.model';
import { type AgeClass, treeProfile } from './world-tree-age.model';
import { buildFallingGeometry, buildLitterGeometry } from './world-tree-extras.model';
import { type TreeGeometry, fitGeometryHeight, mergeGeometry } from './world-tree-geometry.util';
import {
  TREE_DETAIL,
  type TreeDetail,
  buildBarkGeometry,
  buildCardGeometry,
} from './world-tree-mesh.model';
import {
  type CardAmounts,
  type FoliageLook,
  PROCEDURAL_MATERIAL_PREFIX,
  PROCEDURAL_CARD_MOTION,
  cardAmountsForLook,
  cardAmountsForSeason,
  speciesFromMaterialName,
} from './world-tree-procedural.model';
import {
  TREE_SPECIES,
  type TreeSkeleton,
  type TreeSpeciesKey,
  growTreeSkeleton,
} from './world-tree-skeleton.model';

/** Árvore procedural pronta para o kit da natureza (doc 36): mesmo papel de um `.glb`. */
const TEXTURE_DIR = '/assets/game/textures/env';
export const PROCEDURAL_TREE_TEXTURES = {
  cards: `${TEXTURE_DIR}/tex_env_arvore-folhas_atlas.ktx2`,
  bark: (bark: string) => `${TEXTURE_DIR}/tex_env_arvore-casca_${bark}.ktx2`,
} as const;

export type TreeTextureLoader = (url: string, scene: Scene) => Texture | null;

const loadTreeTexture: TreeTextureLoader = (url, scene) => {
  ensureSelfHostedKtx2();
  return new Texture(url, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
};

export interface ProceduralTreeSpec {
  readonly key: TreeSpeciesKey;
  /** Fase da vida (broto a gigante); sem ela, a forma adulta da espécie. */
  readonly age?: AgeClass;
  readonly variant: number;
  readonly heightM: number;
  readonly tier: TreeFileTier;
  /** Folhagem travada (modo de teste); nula segue a estação real. */
  readonly look: FoliageLook | null;
}

interface CardLock {
  readonly cardAmounts: CardAmounts;
}

function meshFrom(scene: Scene, name: string, geometry: TreeGeometry): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geometry.positions;
  data.normals = geometry.normals;
  data.uvs = geometry.uvs;
  data.colors = geometry.colors;
  data.indices = geometry.indices;
  data.applyToMesh(mesh);
  return mesh;
}

function treeMaterial(
  scene: Scene,
  [name, url]: readonly [string, string],
  spec: ProceduralTreeSpec,
  loader: TreeTextureLoader,
): ShaderMaterial {
  const material = createPaintedFoliageMaterial(
    scene,
    name,
    loader(url, scene),
    spec.heightM,
    1,
    true,
  );
  const amounts = spec.look ? cardAmountsForLook(spec.key, spec.look) : SUMMER;
  if (spec.look) material.metadata = { cardAmounts: amounts } satisfies CardLock;
  material.setVector4('seasonCards', new Vector4(...amounts));
  material.setVector3('cardMotion', new Vector3(...PROCEDURAL_CARD_MOTION));
  return material;
}

const SUMMER: CardAmounts = [1, 0, 0.06, 0.15];

/** Copa (folhas e flores), folhas caindo e folhas no chão: um só material, o do atlas. */
function cardsFor(skeleton: TreeSkeleton, detail: TreeDetail): TreeGeometry {
  return [
    buildCardGeometry(skeleton, detail, 'bloom'),
    buildFallingGeometry(skeleton),
    buildLitterGeometry(skeleton),
  ].reduce(
    (merged, part) => mergeGeometry(merged, part),
    buildCardGeometry(skeleton, detail, 'leaf'),
  );
}

/** Monta casca + cards num template escondido, como o `loadTemplate` faz com o `.glb`. */
export function buildProceduralTreeTemplate(
  scene: Scene,
  spec: ProceduralTreeSpec,
  loader: TreeTextureLoader = loadTreeTexture,
): Mesh {
  const profile = spec.age ? treeProfile(spec.key, spec.age) : undefined;
  const skeleton = growTreeSkeleton(spec.key, spec.variant, spec.heightM, profile);
  const detail = TREE_DETAIL[spec.tier];
  const ageTag = spec.age?.key ?? 'adulta';
  const tag = `${PROCEDURAL_MATERIAL_PREFIX}-${spec.key}-${ageTag}-${spec.variant}-${spec.tier}`;
  const barkGeometry = buildBarkGeometry(skeleton, detail);
  const cardGeometry = cardsFor(skeleton, detail);
  const reference = spec.tier === 'ultra' ? undefined : [cardsFor(skeleton, TREE_DETAIL.ultra)];
  fitGeometryHeight([barkGeometry, cardGeometry], spec.heightM, reference);
  const bark = meshFrom(scene, `${tag}-casca`, barkGeometry);
  const cards = meshFrom(scene, `${tag}-folhas`, cardGeometry);
  const barkUrl = PROCEDURAL_TREE_TEXTURES.bark(TREE_SPECIES[spec.key].bark);
  bark.material = treeMaterial(scene, [`${tag}-casca`, barkUrl], spec, loader);
  cards.material = treeMaterial(
    scene,
    [`${tag}-folhas`, PROCEDURAL_TREE_TEXTURES.cards],
    spec,
    loader,
  );
  const merged = Mesh.MergeMeshes([bark, cards], true, true, undefined, false, true);
  if (!merged) throw new Error(`Árvore procedural vazia: ${tag}.`);
  merged.name = tag;
  merged.isVisible = false;
  merged.setEnabled(false);
  merged.isPickable = false;
  return merged;
}

/** Folhagem de um material de árvore procedural pela estação; a travada do teste vence. */
export function syncCardSeason(material: Material, season?: SeasonWeights): void {
  if (!(material instanceof ShaderMaterial) || !material.options.uniforms.includes('seasonCards'))
    return;
  const key = speciesFromMaterialName(material.name);
  if (!key) return;
  const lock = (material.metadata as Partial<CardLock> | null)?.cardAmounts;
  const amounts = lock ?? (season ? cardAmountsForSeason(key, season) : null);
  if (!amounts) return;
  material.setVector4('seasonCards', new Vector4(...amounts));
}
