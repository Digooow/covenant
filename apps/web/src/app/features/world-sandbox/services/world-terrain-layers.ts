import { isStringIn, toUnionKeyed } from './world-data-tuple.util';
import layersData from './world-terrain-layers.data.json';

export const TERRAIN_LAYERS = [
  'grama',
  'terra',
  'rocha',
  'areia',
  'caminho',
  'chao-pedras',
  'cascalho',
  'folhas',
  'musgo',
  'grama-seca',
  'terra-rachada',
  'lama',
  'grama-flores',
] as const;

export type TerrainLayer = (typeof TERRAIN_LAYERS)[number];
export type TerrainBlendLayer = Exclude<TerrainLayer, 'grama'>;
export type TerrainSplatWeights = Readonly<Record<TerrainBlendLayer, number>>;
type L4 = readonly [TerrainBlendLayer, TerrainBlendLayer, TerrainBlendLayer, TerrainBlendLayer];

export const TERRAIN_BLEND_LAYER_NAMES: readonly TerrainBlendLayer[] = TERRAIN_LAYERS.filter(
  (layer): layer is TerrainBlendLayer => layer !== 'grama',
);

export function toTerrainBlendLayer(value: string): TerrainBlendLayer {
  return isStringIn(TERRAIN_BLEND_LAYER_NAMES, value) ? value : 'terra';
}

function toLayerQuad(layers: readonly string[]): L4 {
  return [
    toTerrainBlendLayer(layers[0] ?? 'terra'),
    toTerrainBlendLayer(layers[1] ?? 'rocha'),
    toTerrainBlendLayer(layers[2] ?? 'areia'),
    toTerrainBlendLayer(layers[3] ?? 'caminho'),
  ];
}

export const TERRAIN_SPLAT_ATTRIBUTES: readonly {
  readonly name: string;
  readonly varying: string;
  readonly layers: L4;
}[] = layersData.splatAttributes.map((attribute) => ({
  name: attribute.name,
  varying: attribute.varying,
  layers: toLayerQuad(attribute.layers),
}));

const TERRAIN_BLEND_LAYERS: readonly TerrainBlendLayer[] = TERRAIN_SPLAT_ATTRIBUTES.flatMap(
  (attribute) => attribute.layers,
);

export const EMPTY_SPLAT_WEIGHTS: TerrainSplatWeights = Object.fromEntries(
  TERRAIN_BLEND_LAYERS.map((layer) => [layer, 0]),
) as Record<TerrainBlendLayer, number>;

export interface TerrainLook {
  readonly id: string;
  readonly textureRoot: string;
  readonly tileMetres: Readonly<Record<TerrainLayer, number>>;
  readonly textureFor: Readonly<Record<TerrainLayer, TerrainLayer>>;
}

const SELF_TEXTURED = Object.fromEntries(TERRAIN_LAYERS.map((layer) => [layer, layer])) as Record<
  TerrainLayer,
  TerrainLayer
>;

const TILE_METRES: Readonly<Record<string, number>> = layersData.tileMetres;

export const PAINTED_TERRAIN_LOOK: TerrainLook = {
  id: 'pintado',
  textureRoot: 'assets/game/textures/terrain',
  tileMetres: toUnionKeyed(TERRAIN_LAYERS, (layer) => TILE_METRES[layer] ?? 4),
  textureFor: SELF_TEXTURED,
};
