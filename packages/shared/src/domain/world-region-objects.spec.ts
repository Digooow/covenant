import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { getWorldMapLayout } from './world-map-layout';
import {
  type RegionChunk,
  type RegionObjectInput,
  WORLD_GENERATOR_VERSION,
  type WorldRegionSpec,
  chunkOfObjectId,
  decodeRegionObjects,
  encodeRegionObjects,
  isInsideRegion,
  regionChunkFrame,
} from './world-region-objects';

const LAYOUT = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const REGION: WorldRegionSpec = { id: 'teste', originCx: -1, originCz: 3, chunksX: 2, chunksZ: 2 };
const FRAME = regionChunkFrame(LAYOUT);

function treeIn({ cx, cz }: RegionChunk, shiftM = 0): RegionObjectInput {
  return {
    kind: 'tree',
    x: (cx + 0.5) * FRAME.sizeX + shiftM,
    y: 12.5,
    z: (cz + 0.25) * FRAME.sizeZ,
    scale: 1.25,
    yawRad: 2,
    variant: 4,
  };
}

const encode = () =>
  encodeRegionObjects(LAYOUT, REGION, (chunk) =>
    chunk.cx === 0 ? [treeIn(chunk), { ...treeIn(chunk, 3), kind: 'rock' }] : [],
  );

describe('lista fixa de objetos da região', () => {
  it('devolve cada objeto no lugar, tamanho e giro em que foi gravado', () => {
    const region = decodeRegionObjects(LAYOUT, encode());
    expect(region.header).toMatchObject({
      ...REGION,
      mapId: LAYOUT.mapId,
      generatorVersion: WORLD_GENERATOR_VERSION,
      count: 4,
    });
    const chunk = { cx: 0, cz: 4 };
    const [tree, rock] = region.inChunk(chunk);
    const source = treeIn(chunk);
    expect(tree?.kind).toBe('tree');
    expect(rock?.kind).toBe('rock');
    expect(tree?.x).toBeCloseTo(source.x, 2);
    expect(tree?.z).toBeCloseTo(source.z, 2);
    expect(tree?.y).toBe(source.y);
    expect(tree?.scale).toBeCloseTo(source.scale, 3);
    expect(tree?.yawRad).toBeCloseTo(source.yawRad, 3);
    expect(tree?.variant).toBe(source.variant);
    expect(region.inChunk({ cx: -1, cz: 3 })).toEqual([]);
  });

  it('acha o objeto pelo número dele, que não depende dos vizinhos', () => {
    const region = decodeRegionObjects(LAYOUT, encode());
    const alone = decodeRegionObjects(
      LAYOUT,
      encodeRegionObjects(LAYOUT, REGION, (chunk) =>
        chunk.cx === 0 ? [{ ...treeIn(chunk, 3), kind: 'rock' }] : [],
      ),
    );
    const rock = region.inChunk({ cx: 0, cz: 3 })[1];
    expect(rock).toBeDefined();
    expect(region.byId(rock?.id ?? '')).toEqual(rock);
    expect(alone.inChunk({ cx: 0, cz: 3 })[0]?.id).toBe(rock?.id);
    expect(region.byId('0:3:1:1')).toBeNull();
    expect(region.byId('sem número')).toBeNull();
  });

  it('sabe de que pedaço é o objeto e onde a região acaba', () => {
    expect(chunkOfObjectId('-12:7:100:200')).toEqual({ cx: -12, cz: 7 });
    expect(chunkOfObjectId('12:7')).toBeNull();
    expect(isInsideRegion(REGION, { cx: 0, cz: 4 })).toBe(true);
    expect(isInsideRegion(REGION, { cx: 1, cz: 4 })).toBe(false);
    expect(isInsideRegion(REGION, { cx: -2, cz: 4 })).toBe(false);
  });

  it('recusa objeto fora do pedaço, número repetido e arquivo estragado', () => {
    expect(() =>
      encodeRegionObjects(LAYOUT, REGION, (chunk) => [treeIn(chunk, FRAME.sizeX)]),
    ).toThrow(/fora do pedaço/);
    expect(() =>
      encodeRegionObjects(LAYOUT, REGION, (chunk) => [treeIn(chunk), treeIn(chunk)]),
    ).toThrow(/mesmo número/);
    expect(() => decodeRegionObjects(LAYOUT, encode().slice(0, -3))).toThrow(/incompleto/);
    expect(() => decodeRegionObjects(LAYOUT, new Uint8Array(4))).toThrow(/inválido/);
  });
});
