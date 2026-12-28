/** Quanto o chão sobe por metro em x e em z. */
export type Slope = readonly [x: number, z: number];

/** A inclinação de um tufo vai em um número só: 511 passos por eixo, até 2 m de subida por metro. */
const SLOPE = { MAX: 2, STEPS: 510 } as const;
const BASE = SLOPE.STEPS + 1;

const toStep = (value: number): number =>
  Math.round((Math.min(1, Math.max(-1, value / SLOPE.MAX)) * 0.5 + 0.5) * SLOPE.STEPS);
const fromStep = (step: number): number => ((step / SLOPE.STEPS) * 2 - 1) * SLOPE.MAX;

export function packSlope([x, z]: Slope): number {
  return toStep(x) * BASE + toStep(z);
}

export function unpackSlope(packed: number): Slope {
  return [fromStep(Math.floor(packed / BASE)), fromStep(packed % BASE)];
}

/** Tufo em chão plano, para quem monta um lote à mão. */
export const FLAT_SLOPE = packSlope([0, 0]);

interface TileFrame {
  readonly originX: number;
  readonly originZ: number;
  readonly sampleM: number;
  readonly steps: number;
}

/** Mistura os quatro cantos da célula onde o ponto cai; `read` recebe a coluna e a linha. */
export function cornerBlend(
  { originX, originZ, sampleM, steps }: TileFrame,
  read: (ix: number, iz: number) => number,
): (x: number, z: number) => number {
  return (x, z) => {
    const fx = Math.max(0, Math.min(steps, (x - originX) / sampleM));
    const fz = Math.max(0, Math.min(steps, (z - originZ) / sampleM));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const top = read(ix, iz) * (1 - u) + read(ix + 1, iz) * u;
    const bottom = read(ix, iz + 1) * (1 - u) + read(ix + 1, iz + 1) * u;
    return top * (1 - v) + bottom * v;
  };
}

/**
 * Inclinação do chão em qualquer ponto de um ladrilho, a partir da medida em cada canto (`x`, `z`
 * alternados). É a mesma conta que dá a luz do terreno: a grama escurece na ladeira junto com ele.
 */
export function slopeReader(
  slopes: Float32Array,
  frame: TileFrame,
): (x: number, z: number) => Slope {
  const { steps } = frame;
  const axis = (lane: number) =>
    cornerBlend(
      frame,
      (ix, iz) => slopes[(Math.min(iz, steps) * (steps + 1) + Math.min(ix, steps)) * 2 + lane] ?? 0,
    );
  const alongX = axis(0);
  const alongZ = axis(1);
  return (x, z) => [alongX(x, z), alongZ(x, z)];
}
