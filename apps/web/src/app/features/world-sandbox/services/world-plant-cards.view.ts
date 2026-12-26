import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { NATURE_KIT_CATALOG, type NatureModel, PLANT_MODELS_DIR } from './world-nature-kit.catalog';
import type { SceneryKind } from './world-scenery.model';
import cardsData from './world-plant-cards.data.json';
import { attachPlantCardAlpha } from './world-plant-card-alpha.plugin';

/**
 * Cartazes assados das plantas pequenas de longe (escolha do Rodrigo, 2026-12-25). Com o detalhe
 * máximo, ~360 mil tufos de capim e flores ficam além de 60 m, quase sempre menores que alguns
 * pixels, e cada um desenhava a malha `-far` (~115 triângulos). Agora cada um vira duas fotos
 * cruzadas do próprio `-ultra` (4 triângulos), tiradas por `scripts/blender/build-plant-card-atlas.py`
 * só com a cor da textura; a luz e a névoa da cena acendem o cartaz como acendiam a malha.
 * Nenhuma planta some: perto e no meio seguem as malhas de sempre.
 */
export const PLANT_CARD_KINDS: readonly SceneryKind[] = ['grass', 'tallGrass', 'reed', 'flowers'];

const PLANT_CARD_ATLAS_URL = `${PLANT_MODELS_DIR}/cartazes-plantas.webp`;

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
 * Duas fotos cruzadas: a frente no plano XY e o lado no plano ZY, base no chão. As normais apontam
 * para cima: com a normal do plano, o sol alto quase não acendia o cartaz e o capim de longe ficava
 * escuro, da cor do chão, parecendo falhado perto do capim dourado de perto.
 */
export function plantCardGeometry(card: PlantCard, heightM: number): VertexData {
  const half = card.halfRatio * heightM;
  const top = half * 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  card.cells.slice(0, 2).forEach((cell, view) => {
    const [u0, u1, v0, v1] = cellUv(cell);
    const corners =
      view === 0
        ? [
            [-half, 0, 0],
            [half, 0, 0],
            [half, top, 0],
            [-half, top, 0],
          ]
        : [
            [0, 0, -half],
            [0, 0, half],
            [0, top, half],
            [0, top, -half],
          ];
    for (const corner of corners) positions.push(...corner);
    for (let i = 0; i < 4; i += 1) normals.push(0, 1, 0);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
  });
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  return data;
}

/**
 * Um modelo de cartaz por planta, todos com o mesmo material e o mesmo atlas. `dress` recebe o
 * material para ganhar o mesmo acabamento das plantas de verdade (brilho, curvatura do planeta).
 */
export function createPlantCardTemplates(
  scene: Scene,
  models: Iterable<NatureModel>,
  dress: (material: PBRMaterial) => void,
): Map<NatureModel, Mesh> {
  const atlas = new Texture(PLANT_CARD_ATLAS_URL, scene);
  const material = new PBRMaterial('world-plant-cards', scene);
  material.albedoTexture = atlas;
  material.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  attachPlantCardAlpha(material);
  material.metallic = 0;
  material.roughness = 1;
  dress(material);
  const templates = new Map<NatureModel, Mesh>();
  for (const model of models) {
    const card = CARDS[model.file];
    if (!card) continue;
    const mesh = new Mesh(`${model.file}-cartaz`, scene);
    plantCardGeometry(card, model.heightM).applyToMesh(mesh);
    mesh.geometry?.clearCachedData();
    mesh.material = material;
    mesh.isVisible = false;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    templates.set(model, mesh);
  }
  return templates;
}
