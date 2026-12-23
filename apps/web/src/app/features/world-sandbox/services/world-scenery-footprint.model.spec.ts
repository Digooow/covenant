import {
  SCENERY_COLLISION,
  crossSectionPoints,
  measureRockFootprint,
  measureTrunkFootprint,
  rockCollider,
  trunkCollider,
} from './world-scenery-footprint.model';

interface TubeSpec {
  readonly cx: number;
  readonly cz: number;
  readonly radius: number;
  readonly fromY: number;
  readonly toY: number;
}

const SEGMENTS = 16;
const RINGS = 6;

/** Malha de um tubo (tronco ou bloco da copa), como as de um modelo de verdade. */
function appendTube(positions: number[], indices: number[], tube: TubeSpec): void {
  const base = positions.length / 3;
  for (let ring = 0; ring <= RINGS; ring += 1) {
    const y = tube.fromY + ((tube.toY - tube.fromY) * ring) / RINGS;
    for (let seg = 0; seg < SEGMENTS; seg += 1) {
      const angle = (seg / SEGMENTS) * Math.PI * 2;
      positions.push(
        tube.cx + Math.cos(angle) * tube.radius,
        y,
        tube.cz + Math.sin(angle) * tube.radius,
      );
    }
  }
  for (let ring = 0; ring < RINGS; ring += 1) {
    for (let seg = 0; seg < SEGMENTS; seg += 1) {
      const a = base + ring * SEGMENTS + seg;
      const b = base + ring * SEGMENTS + ((seg + 1) % SEGMENTS);
      indices.push(a, b, a + SEGMENTS, b, b + SEGMENTS, a + SEGMENTS);
    }
  }
}

function meshOf(...tubes: readonly TubeSpec[]): { positions: number[]; indices: number[] } {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const tube of tubes) appendTube(positions, indices, tube);
  return { positions, indices };
}

describe('Pegada de colisão dos modelos', () => {
  it('acha o tronco fora do centro e com a grossura real, ignorando a copa', () => {
    const { positions, indices } = meshOf(
      { cx: 0.1, cz: 0.8, radius: 0.6, fromY: 0, toY: 4 },
      { cx: -1.5, cz: -0.5, radius: 3, fromY: 4, toY: 9 },
    );
    const footprint = measureTrunkFootprint(positions, indices);
    expect(footprint.offsetX).toBeCloseTo(0.1, 1);
    expect(footprint.offsetZ).toBeCloseTo(0.8, 1);
    expect(footprint.radiusM).toBeGreaterThan(0.55);
    expect(footprint.radiusM).toBeLessThanOrEqual(0.6);
    expect(footprint.heightM).toBeCloseTo(9, 5);
  });

  it('corta os triângulos no plano, não só os vértices (anéis esparsos)', () => {
    const { positions, indices } = meshOf({ cx: 0, cz: 0, radius: 1, fromY: 0, toY: 12 });
    expect(crossSectionPoints(positions, indices, [1.1]).length).toBeGreaterThan(0);
  });

  it('sem corte possível, usa um raio pela altura do modelo', () => {
    const footprint = measureTrunkFootprint([0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0], [0, 1, 2]);
    expect(footprint.offsetX).toBe(0);
    expect(footprint.radiusM).toBeCloseTo(10 * SCENERY_COLLISION.FALLBACK_RADIUS_SHARE, 5);
  });

  it('mede a pedra no meio de baixo', () => {
    const { positions, indices } = meshOf({ cx: 0.2, cz: 0, radius: 0.7, fromY: 0, toY: 1.1 });
    const footprint = measureRockFootprint(positions, indices);
    expect(footprint.offsetX).toBeCloseTo(0.2, 1);
    expect(footprint.radiusM).toBeCloseTo(0.7, 1);
    expect(footprint.heightM).toBeCloseTo(1.1, 5);
  });

  it('gira e escala a pegada igual à matriz da instância na tela', () => {
    const collider = trunkCollider(
      { x: 10, y: 2, z: 20, scale: 2, yawRad: Math.PI / 2 },
      { offsetX: 1, offsetZ: 0, radiusM: 0.5, heightM: 9 },
    );
    expect(collider.x).toBeCloseTo(10, 5);
    expect(collider.z).toBeCloseTo(18, 5);
    expect(collider.radiusM).toBeCloseTo(1, 5);
    expect(collider.y).toBeCloseTo(2 - SCENERY_COLLISION.BASE_SINK_M, 5);
    expect(collider.heightM).toBeCloseTo(
      SCENERY_COLLISION.TRUNK_COLLIDER_HEIGHT_M + SCENERY_COLLISION.BASE_SINK_M,
      5,
    );
  });

  it('pedra até a altura do degrau não tem corpo; maior vira cilindro da altura dela', () => {
    const footprint = { offsetX: 0, offsetZ: 0, radiusM: 0.6, heightM: 1 };
    const placement = { x: 0, y: 0, z: 0, yawRad: 0 };
    expect(rockCollider({ ...placement, scale: 0.3 }, footprint)).toBeNull();
    const big = rockCollider({ ...placement, scale: 2 }, footprint);
    expect(big?.radiusM).toBeCloseTo(1.2, 5);
    expect(big?.heightM).toBeCloseTo(2 + SCENERY_COLLISION.BASE_SINK_M, 5);
  });
});
