/**
 * Tapete 3D da vegetação baixa (trigo, capim, flores, samambaia, arbusto) da região: uma malha em
 * cima do chão, na altura das plantas, com a cor e a densidade delas em cada ponto. De longe ele
 * ocupa o lugar de centenas de milhares de tufos, com volume e sem chuvisco.
 */
const STEPS = 255;
const HEIGHT_MAX_M = 4;
const MAX_DEPTH = 4;
const CELLS_PER_CHUNK = 8;

export const CARPET_KINDS = ['tallGrass', 'grass', 'flowers', 'fern', 'reed', 'bush'];

function createCells(columns, rows) {
  const size = columns * rows;
  return {
    columns,
    rows,
    top: new Float64Array(size),
    side: new Float64Array(size),
    height: new Float64Array(size),
    rgb: new Float64Array(size * 3),
  };
}

/** Cada planta conta nos quatro vértices em volta dela, pela distância. */
function addPlant(cells, col, row, plant) {
  const baseCol = Math.floor(col);
  const baseRow = Math.floor(row);
  for (const [dc, dr] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const c = baseCol + dc;
    const r = baseRow + dr;
    if (c < 0 || r < 0 || c >= cells.columns || r >= cells.rows) continue;
    const share = (1 - Math.abs(col - c)) * (1 - Math.abs(row - r));
    const at = r * cells.columns + c;
    const weight = share * (plant.top + plant.side);
    cells.top[at] += share * plant.top;
    cells.side[at] += share * plant.side;
    cells.height[at] += weight * plant.heightM;
    plant.color.forEach((value, k) => {
      cells.rgb[at * 3 + k] += weight * value;
    });
  }
}

/** Borda da região: metade ou um quarto da área do vértice cai fora; conta só a de dentro. */
function insideShare(index, count) {
  return index === 0 || index === count - 1 ? 0.5 : 1;
}

const toByte = (value, max) => Math.round((Math.min(max, Math.max(0, value)) / max) * STEPS);

/**
 * Por vértice: altura do chão (float32), altura das plantas (até 4 m), profundidade óptica vista de
 * cima e de lado (até 4), e cor. As colunas vão uma depois da outra.
 */
function encodeCarpet(cells, groundAt, cellAreaM2) {
  const size = cells.columns * cells.rows;
  const bytes = new Uint8Array(size * 10);
  const ground = new Float32Array(bytes.buffer, 0, size);
  const looks = bytes.subarray(size * 4);
  for (let at = 0; at < size; at += 1) {
    const col = at % cells.columns;
    const row = Math.floor(at / cells.columns);
    ground[at] = groundAt(col, row);
    const area = cellAreaM2 * insideShare(col, cells.columns) * insideShare(row, cells.rows);
    const weight = cells.top[at] + cells.side[at];
    const look = [
      toByte(weight > 0 ? cells.height[at] / weight : 0, HEIGHT_MAX_M),
      toByte(cells.top[at] / area, MAX_DEPTH),
      toByte(cells.side[at] / area, MAX_DEPTH),
      ...[0, 1, 2].map((k) => toByte(weight > 0 ? cells.rgb[at * 3 + k] / weight : 0, 1)),
    ];
    looks.set(look, at * 6);
  }
  return bytes;
}

export function createCarpetBaker({ region, chunkSize, heightAt }) {
  const columns = region.chunksX * CELLS_PER_CHUNK + 1;
  const rows = region.chunksZ * CELLS_PER_CHUNK + 1;
  const cells = createCells(columns, rows);
  const stepX = chunkSize.sizeX / CELLS_PER_CHUNK;
  const stepZ = chunkSize.sizeZ / CELLS_PER_CHUNK;
  const originX = region.originCx * chunkSize.sizeX;
  const originZ = region.originCz * chunkSize.sizeZ;
  return {
    /** Partes prontas de outra linha de execução entram somando. */
    cells,
    merge: (other) => {
      for (const field of ['top', 'side', 'height', 'rgb']) {
        for (let at = 0; at < cells[field].length; at += 1) cells[field][at] += other[field][at];
      }
    },
    add: (plant) =>
      addPlant(cells, (plant.x - originX) / stepX, (plant.z - originZ) / stepZ, plant),
    encode: () =>
      encodeCarpet(
        cells,
        (col, row) => heightAt(originX + col * stepX, originZ + row * stepZ),
        stepX * stepZ,
      ),
  };
}
