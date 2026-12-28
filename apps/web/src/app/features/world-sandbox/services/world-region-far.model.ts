import {
  type RegionChunk,
  type RegionObject,
  type RegionObjects,
  type WorldObjectKind,
  type WorldRegionSpec,
  regionChunkFrame,
  type WorldMapLayout,
} from '@covenant/shared';
import { NATURE_KIT_CATALOG, type NatureModel } from './world-nature-kit.catalog';
import modelsData from './world-region-models.data.json';

/**
 * Vista de longe da região fixa: cada árvore e pedra da lista vira uma versão 3D leve no lugar,
 * no tamanho e no giro exatos da de verdade. Aqui só as contas (quem desenha é
 * `world-region-far.view.ts`).
 */
export interface LightLevel {
  readonly positions: readonly number[];
  readonly normals: readonly number[];
  readonly colors: readonly number[];
  readonly indices: readonly number[];
}

export interface LightModelEntry {
  readonly leafy: boolean;
  readonly levels: readonly LightLevel[];
}

const LIGHT_MODELS = new Map<string, LightModelEntry>(Object.entries(modelsData));

/** Versões leves de um modelo, da mais cheia para a mais vazia. */
export function lightModelOf(model: NatureModel): LightModelEntry | undefined {
  return LIGHT_MODELS.get(model.file);
}

/**
 * Faixas de distância (m) de cada nível leve. A última vai até o horizonte; pedra só até onde ela
 * ainda ocupa mais de um pixel.
 */
export const REGION_FAR_BANDS: Readonly<Record<'tree' | 'stone', readonly number[]>> = {
  tree: [0, 900, 2_400, 1_000_000],
  stone: [0, 900, 1_800],
};

/** Lado do bloco desenhado de uma vez, em pedaços (~1,1 km): poucas chamadas de desenho. */
export const REGION_BATCH_CHUNKS = 16;
const MATRIX_FLOATS = 16;
const META_FLOATS = 4;
const META_ALIVE = 3;

export interface RegionBatch {
  readonly model: NatureModel;
  readonly entry: LightModelEntry;
  readonly count: number;
  readonly matrices: Float32Array;
  /** Coluna e linha do pedaço na região, sorte (0 a 1) e 1 de pé / 0 cortada. */
  readonly meta: Float32Array;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface RegionSlot {
  readonly batch: RegionBatch;
  readonly index: number;
}

export interface RegionFarPlan {
  readonly batches: readonly RegionBatch[];
  readonly slots: ReadonlyMap<string, RegionSlot>;
}

export function modelOfObject(object: {
  readonly kind: WorldObjectKind;
  readonly variant: number;
}): NatureModel | undefined {
  const models = NATURE_KIT_CATALOG[object.kind];
  return models[object.variant % models.length];
}

interface BatchDraft {
  readonly model: NatureModel;
  readonly entry: LightModelEntry;
  readonly members: { readonly object: RegionObject; readonly chunk: RegionChunk }[];
}

function draftObject(
  drafts: Map<string, BatchDraft>,
  block: string,
  member: BatchDraft['members'][number],
): void {
  const model = modelOfObject(member.object);
  const entry = model && LIGHT_MODELS.get(model.file);
  if (!model || !entry) return;
  const key = `${block}:${model.file}`;
  const draft = drafts.get(key) ?? { model, entry, members: [] };
  draft.members.push(member);
  drafts.set(key, draft);
}

function draftBatches(objects: RegionObjects): Iterable<BatchDraft> {
  const drafts = new Map<string, BatchDraft>();
  const { originCx, originCz, chunksX, chunksZ } = objects.header;
  for (let row = 0; row < chunksZ; row += 1) {
    for (let col = 0; col < chunksX; col += 1) {
      const chunk = { cx: originCx + col, cz: originCz + row };
      const block = `${Math.floor(col / REGION_BATCH_CHUNKS)}:${Math.floor(row / REGION_BATCH_CHUNKS)}`;
      for (const object of objects.inChunk(chunk)) {
        draftObject(drafts, block, { object, chunk: { cx: col, cz: row } });
      }
    }
  }
  return drafts.values();
}

/** Sorte fixa da árvore: espalha a troca de nível, para não trocar um anel inteiro junto. */
function rollOf(object: RegionObject): number {
  return Math.abs(Math.sin(object.x * 12.9898 + object.z * 78.233) * 43_758.5453) % 1;
}

function fillBatch({ model, entry, members }: BatchDraft): RegionBatch {
  const matrices = new Float32Array(members.length * MATRIX_FLOATS);
  const meta = new Float32Array(members.length * META_FLOATS);
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const [index, { object, chunk }] of members.entries()) {
    const cos = Math.cos(object.yawRad) * object.scale;
    const sin = Math.sin(object.yawRad) * object.scale;
    const { x, y, z, scale } = object;
    matrices.set(
      [cos, 0, -sin, 0, 0, scale, 0, 0, sin, 0, cos, 0, x, y, z, 1],
      index * MATRIX_FLOATS,
    );
    meta.set([chunk.cx, chunk.cz, rollOf(object), 1], index * META_FLOATS);
    const reach = model.heightM * scale;
    min[0] = Math.min(min[0], x - reach);
    min[1] = Math.min(min[1], y);
    min[2] = Math.min(min[2], z - reach);
    max[0] = Math.max(max[0], x + reach);
    max[1] = Math.max(max[1], y + reach);
    max[2] = Math.max(max[2], z + reach);
  }
  return { model, entry, count: members.length, matrices, meta, min, max };
}

export function planRegionFar(objects: RegionObjects): RegionFarPlan {
  const slots = new Map<string, RegionSlot>();
  const batches = Array.from(draftBatches(objects), (draft) => {
    const batch = fillBatch(draft);
    if (batch.entry.leafy) {
      for (const [index, { object }] of draft.members.entries())
        slots.set(object.id, { batch, index });
    }
    return batch;
  });
  return { batches, slots };
}

/** Marca a árvore de pé ou cortada; devolve se mudou. */
export function setSlotStanding(slot: RegionSlot, standing: boolean): boolean {
  const at = slot.index * META_FLOATS + META_ALIVE;
  const next = standing ? 1 : 0;
  if (slot.batch.meta[at] === next) return false;
  slot.batch.meta[at] = next;
  return true;
}

const CARPET = { CELLS_PER_CHUNK: 8, HEIGHT_MAX_M: 4, DEPTH_MAX: 4, LOOK_BYTES: 6 } as const;
const BYTE = 255;

export interface RegionCarpet {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  /** Altura das plantas e profundidade óptica de cima e de lado. */
  readonly plants: Float32Array;
  readonly indices: Uint32Array;
}

/** Lê o tapete assado (`scripts/world-region/carpet.mjs`) numa malha só, com a normal do relevo. */
export function decodeRegionCarpet(
  layout: WorldMapLayout,
  region: WorldRegionSpec,
  file: ArrayBuffer,
): RegionCarpet {
  const columns = region.chunksX * CARPET.CELLS_PER_CHUNK + 1;
  const rows = region.chunksZ * CARPET.CELLS_PER_CHUNK + 1;
  const size = columns * rows;
  if (file.byteLength !== size * (4 + CARPET.LOOK_BYTES)) throw new Error('Tapete incompleto.');
  const ground = new Float32Array(file, 0, size);
  const looks = new Uint8Array(file, size * 4);
  const { sizeX, sizeZ } = regionChunkFrame(layout);
  const stepX = sizeX / CARPET.CELLS_PER_CHUNK;
  const stepZ = sizeZ / CARPET.CELLS_PER_CHUNK;
  const positions = new Float32Array(size * 3);
  const normals = new Float32Array(size * 3);
  const colors = new Float32Array(size * 4);
  const plants = new Float32Array(size * 4);
  const heightAt = (col: number, row: number) =>
    ground[
      Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, col))
    ] ?? 0;
  const look = (at: number, field: number) => (looks[at * CARPET.LOOK_BYTES + field] ?? 0) / BYTE;
  for (let at = 0; at < size; at += 1) {
    const col = at % columns;
    const row = Math.floor(at / columns);
    positions[at * 3] = region.originCx * sizeX + col * stepX;
    positions[at * 3 + 1] = heightAt(col, row);
    positions[at * 3 + 2] = region.originCz * sizeZ + row * stepZ;
    const slopeX = (heightAt(col + 1, row) - heightAt(col - 1, row)) / (2 * stepX);
    const slopeZ = (heightAt(col, row + 1) - heightAt(col, row - 1)) / (2 * stepZ);
    const length = Math.hypot(slopeX, 1, slopeZ);
    normals.set([-slopeX / length, 1 / length, -slopeZ / length], at * 3);
    plants.set(
      [
        look(at, 0) * CARPET.HEIGHT_MAX_M,
        look(at, 1) * CARPET.DEPTH_MAX,
        look(at, 2) * CARPET.DEPTH_MAX,
        0,
      ],
      at * 4,
    );
    colors.set([look(at, 3), look(at, 4), look(at, 5), 1], at * 4);
  }
  return { positions, normals, colors, plants, indices: gridIndices(columns, rows) };
}

function gridIndices(columns: number, rows: number): Uint32Array {
  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let at = 0;
  for (let row = 0; row < rows - 1; row += 1) {
    for (let col = 0; col < columns - 1; col += 1) {
      const a = row * columns + col;
      indices.set([a, a + columns, a + 1, a + 1, a + columns, a + columns + 1], at);
      at += 6;
    }
  }
  return indices;
}

/** Tempo da troca da versão leve pela planta de verdade: ela aparece por baixo antes de a leve sair. */
const REVEAL_MS = 450;

/**
 * Quais pedaços já têm a natureza de verdade na tela (0 = mostra a versão leve, 255 = some). A leve
 * só sai depois que a de verdade foi desenhada, em pontilhado; se a de verdade sai, ela volta no
 * mesmo quadro. Nunca há buraco.
 */
export class RegionMask {
  readonly data: Uint8Array;
  private readonly progress: Float32Array;
  private readonly drawn: Uint8Array;
  private moving = false;

  constructor(private readonly region: WorldRegionSpec) {
    const size = region.chunksX * region.chunksZ;
    this.data = new Uint8Array(size);
    this.progress = new Float32Array(size);
    this.drawn = new Uint8Array(size);
  }

  setDrawn(chunks: Iterable<RegionChunk>): void {
    this.drawn.fill(0);
    for (const { cx, cz } of chunks) {
      const col = cx - this.region.originCx;
      const row = cz - this.region.originCz;
      if (col < 0 || row < 0 || col >= this.region.chunksX || row >= this.region.chunksZ) continue;
      this.drawn[row * this.region.chunksX + col] = 1;
    }
    this.moving = true;
  }

  /** Avança a troca; devolve se a textura mudou. */
  step(elapsedMs: number): boolean {
    if (!this.moving) return false;
    let changed = false;
    this.moving = false;
    for (let at = 0; at < this.drawn.length; at += 1) {
      const before = this.progress[at] ?? 0;
      const next = this.drawn[at] ? Math.min(1, before + elapsedMs / REVEAL_MS) : 0;
      if (next === before) continue;
      this.progress[at] = next;
      this.data[at] = Math.round(next * BYTE);
      changed = true;
      if (next < 1 && this.drawn[at]) this.moving = true;
    }
    return changed;
  }
}
