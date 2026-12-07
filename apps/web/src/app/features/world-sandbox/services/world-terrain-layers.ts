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

export const TERRAIN_SPLAT_ATTRIBUTES = [
  { name: 'splat', varying: 'vSplat', layers: ['terra', 'rocha', 'areia', 'caminho'] },
  {
    name: 'splatB',
    varying: 'vSplatB',
    layers: ['chao-pedras', 'cascalho', 'folhas', 'musgo'],
  },
  {
    name: 'splatC',
    varying: 'vSplatC',
    layers: ['grama-seca', 'terra-rachada', 'lama', 'grama-flores'],
  },
] as const satisfies readonly {
  readonly name: string;
  readonly varying: string;
  readonly layers: readonly TerrainBlendLayer[];
}[];

export const TERRAIN_BLEND_LAYERS: readonly TerrainBlendLayer[] = TERRAIN_SPLAT_ATTRIBUTES.flatMap(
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
  tileMetres: {
    grama: 4,
    terra: 4,
    rocha: 6,
    areia: 5,
    caminho: 3.5,
    'chao-pedras': 3.5,
    cascalho: 3,
    folhas: 4,
    musgo: 4,
    'grama-seca': 4,
    'terra-rachada': 5,
    lama: 4,
    'grama-flores': 4,
  },
  textureFor: SELF_TEXTURED,
};
