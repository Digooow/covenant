import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { ensureSelfHostedKtx2 } from '../../../core/engine-ports/babylon-stage.util';
import { NATURE_KIT_CATALOG, type NatureModel, PLANT_MODELS_DIR } from './world-nature-kit.catalog';
import type { SceneryKind } from './world-scenery.model';
import cardsData from './world-plant-cards.data.json';
import { attachPlantCardAlpha } from './world-plant-card-alpha.plugin';
import type { PlantGroundLook } from './world-plant-ground-tone.plugin';

/**
 * Cartazes assados das plantas pequenas de longe (escolha do Rodrigo, 2026-12-25). Com o detalhe
 * máximo, ~360 mil tufos de capim e flores ficam além de 60 m, quase sempre menores que alguns
 * pixels, e cada um desenhava a malha `-far` (~115 triângulos). Agora cada um vira duas fotos
 * cruzadas do próprio `-ultra` (4 triângulos), tiradas por `scripts/blender/build-plant-card-atlas.py`
 * só com a cor da textura; a luz e a névoa da cena acendem o cartaz como acendiam a malha.
 * Nenhuma planta some: perto e no meio seguem as malhas de sempre.
 */
export const PLANT_CARD_KINDS: readonly SceneryKind[] = ['grass', 'tallGrass', 'reed', 'flowers'];

const PLANT_CARD_ATLAS_URL = `${PLANT_MODELS_DIR}/cartazes-plantas.ktx2`;

interface PlantCard {
  readonly cells: readonly number[];
  readonly halfRatio: number;
}

const CARDS = cardsData.cards as Readonly<Record<string, PlantCard>>;

/** Modelos das plantas pequenas que têm cartaz no atlas. */
export function plantCardModels(): Set<NatureModel> {
  return new Set(
    PLANT_CARD_KINDS.flatMap((kind) => NATURE_KIT_CATALOG[kind]).filter(
      (model) => model.tiered === true && CARDS[model.file] !== undefined,
    ),
  );
}

function cellUv(cell: number): readonly [number, number, number, number] {
  const { tilePx, gutterPx, cols, rows } = cardsData;
  const width = cols * tilePx;
  const height = rows * tilePx;
  const left = (cell % cols) * tilePx + gutterPx;
  const top = Math.floor(cell / cols) * tilePx + gutterPx;
  const inner = tilePx - gutterPx * 2;
  return [left / width, (left + inner) / width, 1 - (top + inner) / height, 1 - top / height];
}

/**
 * Normal de cada foto: deitada na direção da foto, com um pouco para cima. Assim a luz média do
 * cartaz fica perto da do tufo 3D (folhas de todos os lados: ~0,25 da luz do sol a 20°, 45° e
 * 70°, medido nos modelos `-lite`), e a troca de tufo para cartaz não vira um anel claro. Com a
 * normal para cima o cartaz pegava 2 a 4 vezes mais sol que o tufo (relato do Rodrigo,
 * 2026-12-26: o círculo em volta do herói mudava de cor ao se afastar).
 */
const NORMAL_LIFT = 0.2;
function liftedNormal(x: number, z: number): readonly [number, number, number] {
  const length = Math.hypot(x, NORMAL_LIFT, z);
  return [x / length, NORMAL_LIFT / length, z / length];
}
const CARD_NORMALS: readonly (readonly [number, number, number])[] = [
  liftedNormal(0, -1),
  liftedNormal(-1, 0),
  liftedNormal(0, -1),
];

/** Altura da foto de cima, em fração da altura da planta (o meio da massa de folhas). */
const TOP_VIEW_HEIGHT = 0.55;

function cardCorners(view: number, half: number, top: number, flatY: number): number[][] {
  if (view === 0) {
    return [
      [-half, 0, 0],
      [half, 0, 0],
      [half, top, 0],
      [-half, top, 0],
    ];
  }
  if (view === 1) {
    return [
      [0, 0, -half],
      [0, 0, half],
      [0, top, half],
      [0, top, -half],
    ];
  }
  return [
    [-half, flatY, -half],
    [half, flatY, -half],
    [half, flatY, half],
    [-half, flatY, half],
  ];
}

/**
 * Duas fotos cruzadas em pé (a frente no plano XY e o lado no plano ZY, base no chão) e uma
 * deitada, tirada de cima. Voando, a câmera olha o campo de cima: as fotos em pé viram duas linhas
 * finas e o capim de longe parecia falhado perto dos tufos 3D de perto, que de cima cobrem a
 * pegada inteira (relato do Rodrigo, 2026-12-26, voando a 109 m). Do chão a foto deitada fica de
 * lado e quase não aparece.
 */
export function plantCardGeometry(card: PlantCard, heightM: number): VertexData {
  const half = card.halfRatio * heightM;
  const top = half * 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  card.cells.slice(0, 3).forEach((cell, view) => {
    const [u0, u1, v0, v1] = cellUv(cell);
    const flatY = heightM * TOP_VIEW_HEIGHT;
    for (const corner of cardCorners(view, half, top, flatY)) positions.push(...corner);
    const base = view * 4;
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    const normal = CARD_NORMALS[view] ?? [0, 1, 0];
    for (let i = 0; i < 4; i += 1) normals.push(...normal);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  });
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  return data;
}

/**
 * Um modelo de cartaz por planta, todos com o mesmo atlas e um material por tom de chão (verde,
 * dourado e flores). `dress` recebe o material para ganhar o mesmo acabamento das plantas de verdade (brilho, curvatura do planeta).
 */
export function createPlantCardTemplates(
  scene: Scene,
  models: Iterable<NatureModel>,
  dress: (material: PBRMaterial, ground?: PlantGroundLook) => void,
): Map<NatureModel, Mesh> {
  ensureSelfHostedKtx2();
  const atlas = new Texture(PLANT_CARD_ATLAS_URL, scene);
  const materials = new Map<PlantGroundLook | undefined, PBRMaterial>();
  const materialFor = (ground: PlantGroundLook | undefined): PBRMaterial => {
    const shared = materials.get(ground);
    if (shared) return shared;
    const material = new PBRMaterial('world-plant-cards', scene);
    materials.set(ground, material);
    material.albedoTexture = atlas;
    material.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
    attachPlantCardAlpha(material);
    material.metallic = 0;
    material.roughness = 1;
    dress(material, ground);
    return material;
  };
  const templates = new Map<NatureModel, Mesh>();
  for (const model of models) {
    const card = CARDS[model.file];
    if (!card) continue;
    const mesh = new Mesh(`${model.file}-cartaz`, scene);
    plantCardGeometry(card, model.heightM).applyToMesh(mesh);
    mesh.geometry?.clearCachedData();
    mesh.material = materialFor(model.ground);
    mesh.isVisible = false;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    templates.set(model, mesh);
  }
  return templates;
}
