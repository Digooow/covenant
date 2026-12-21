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
export const TERRAIN_SPLAT_ATTRIBUTES = layersData.splatAttributes as unknown as readonly {
  readonly name: string;
  readonly varying: string;
  readonly layers: L4;
}[];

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

export const PAINTED_TERRAIN_LOOK: TerrainLook = {
  id: 'pintado',
  textureRoot: 'assets/game/textures/terrain',
  tileMetres: layersData.tileMetres as unknown as Readonly<Record<TerrainLayer, number>>,
  textureFor: SELF_TEXTURED,
};
