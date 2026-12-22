import {
  type PlantGeometry,
  type Vec3,
  emptyPlantGeometry,
  pushArchedBlade,
  pushCrossedStem,
  pushCurvedLeaf,
  pushDomedDisk,
  pushSculptedPetal,
  seededUnit,
} from './world-botanical-primitives.model';
import plantData from './world-ground-plants.data.json';

const { BLADE, TURF, FLOWER, FERN, SHAFT } = plantData;

export type { PlantGeometry } from './world-botanical-primitives.model';
export { seededUnit } from './world-botanical-primitives.model';

export function grassClumpGeometry(
  blades: number,
  widen = 1,
  segments: number = BLADE.SEGMENTS,
  thick = 1,
): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < blades; i += 1) {
    const radius = Math.sqrt(seededUnit(i + 1)) * BLADE.SPREAD_M * Math.sqrt(widen);
    const angle = seededUnit(i + 7) * Math.PI * 2;
    const isLowFiller = i % 3 === 0;
    const heightMul = isLowFiller ? 0.58 : 1;
    const leanBonus = isLowFiller ? 0.08 : 0;
    pushArchedBlade(
      geo,
      [Math.cos(angle) * radius, 0, Math.sin(angle) * radius],
      [
        (BLADE.HEIGHT_MIN_M + seededUnit(i + 13) * BLADE.HEIGHT_SPAN_M) * heightMul,
        (BLADE.WIDTH_MIN_M + seededUnit(i + 3) * BLADE.WIDTH_SPAN_M) *
          widen *
          thick *
          (isLowFiller ? BLADE.LOW_FILLER_WIDEN : 1),
        (BLADE.LEAN_MIN_M + seededUnit(i + 5) * BLADE.LEAN_SPAN_M + leanBonus) * Math.sqrt(widen),
      ],
      seededUnit(i + 21) * Math.PI,
      segments,
    );
  }
  return geo;
}

/** Touceira de lâminas com o eixo de cada lâmina em `pivots` (x, z por vértice, vai no uv2). */
export interface BladeClumpGeometry extends PlantGeometry {
  readonly pivots: number[];
}

/** Largura média de uma lâmina (m): o shader alarga a lâmina pelo próprio eixo para não sumir. */
export function averageBladeWidthM(widen = 1, thick = 1): number {
  return 2 * (BLADE.WIDTH_MIN_M + BLADE.WIDTH_SPAN_M / 2) * widen * thick;
}

/**
 * A mesma touceira de `grassClumpGeometry`, com o eixo de cada lâmina: longe da câmera o shader
 * alarga só a lâmina em volta do eixo dela, sem abrir a touceira nem achatar o tufo.
 */
export function bladeClumpGeometry(
  blades: number,
  widen = 1,
  segments: number = BLADE.SEGMENTS,
  thick = 1,
): BladeClumpGeometry {
  const geo = grassClumpGeometry(blades, widen, segments, thick);
  const perBlade = Math.max(1, segments) * 2 + 1;
  const at = (index: number): number => geo.positions[index] ?? 0;
  const pivots: number[] = [];
  for (let first = 0; first < geo.positions.length / 3; first += perBlade) {
    for (let v = first; v < first + perBlade - 1; v += 2) {
      const mx = (at(v * 3) + at(v * 3 + 3)) / 2;
      const mz = (at(v * 3 + 2) + at(v * 3 + 5)) / 2;
      pivots.push(mx, mz, mx, mz);
    }
    const tip = (first + perBlade - 1) * 3;
    pivots.push(at(tip), at(tip + 2));
  }
  return { ...geo, pivots };
}

export function lowTurfGeometry(blades: number, widen = 1): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < blades; i += 1) {
    const radius = Math.sqrt(seededUnit(i + 101)) * TURF.SPREAD_M * Math.sqrt(widen);
    const angle = seededUnit(i + 107) * Math.PI * 2;
    pushArchedBlade(
      geo,
      [Math.cos(angle) * radius, 0, Math.sin(angle) * radius],
      [
        TURF.HEIGHT_MIN_M + seededUnit(i + 113) * TURF.HEIGHT_SPAN_M,
        (TURF.WIDTH_MIN_M + seededUnit(i + 103) * TURF.WIDTH_SPAN_M) * widen,
        (TURF.LEAN_MIN_M + seededUnit(i + 105) * TURF.LEAN_SPAN_M) * Math.sqrt(widen),
      ],
      seededUnit(i + 121) * Math.PI * 2,
      1,
    );
  }
  for (let i = 0; i < TURF.BROAD_LEAVES; i += 1) {
    const yaw = (i / TURF.BROAD_LEAVES) * Math.PI * 2 + seededUnit(i + 140) * 0.7;
    const reach = 0.06 + seededUnit(i + 150) * 0.14;
    pushCurvedLeaf(geo, [Math.cos(yaw) * reach, 0.01, Math.sin(yaw) * reach], {
      yaw: yaw + (seededUnit(i + 160) - 0.5) * 0.8,
      length: 0.11 * widen,
      width: 0.022 * widen,
      arch: 0.055,
      droop: 0.03,
      paint: 0,
    });
  }
  return geo;
}

function pushWildBlossom(geo: PlantGeometry, top: Vec3, radius: number, petals: number): void {
  for (let i = 0; i < petals; i += 1) {
    const yaw = (i / petals) * Math.PI * 2 + seededUnit(i + 211) * 0.2;
    pushSculptedPetal(geo, top, {
      yaw,
      pitch: 0.28,
      length: radius,
      width: radius * 0.42,
      cup: 0.01,
      paint: FLOWER.PETAL_PAINT,
    });
  }
  pushDomedDisk(geo, [top[0], top[1] + 0.002, top[2]], {
    radius: radius * 0.28,
    height: 0.009,
    segments: 6,
    paint: FLOWER.CENTER_PAINT,
  });
}

export function flowerGeometry(): PlantGeometry {
  const geo = grassClumpGeometry(FLOWER.STEMS, 1, 1);
  const stems: readonly [Vec3, number, number, number, number][] = [
    [[0.02, 0, 0.01], 0.36, 0.04, 0.4, 0.042],
    [[-0.03, 0, 0.02], 0.29, 0.05, 2.3, 0.034],
    [[0.01, 0, -0.03], 0.24, 0.04, 4.1, 0.03],
  ];
  for (const [base, height, lean, yaw, radius] of stems) {
    pushCurvedLeaf(geo, base, {
      yaw: yaw + 1.1,
      length: 0.12,
      width: 0.024,
      arch: 0.04,
      droop: 0.02,
      paint: 0,
    });
    const top = pushCrossedStem(geo, base, [height, 0.007, lean, yaw]);
    pushWildBlossom(geo, top, radius, 4);
  }
  return geo;
}

function frondPoint(yaw: number, length: number, rise: number, t: number): Vec3 {
  const out = length * t;
  const y =
    rise * Math.sin(Math.PI * Math.min(1, t * FERN.ARCH)) * (1 - FERN.DROOP * t * t) + FERN.LIFT_M;
  return [Math.cos(yaw) * out, y, Math.sin(yaw) * out];
}

function pushLeaflet(
  geo: PlantGeometry,
  a: Vec3,
  b: Vec3,
  side: Vec3,
  t0: number,
  t1: number,
): void {
  const forward: Vec3 = [b[0] - a[0], 0, b[2] - a[2]];
  const forwardLength = Math.hypot(forward[0], forward[2]) || 1;
  const leaflet = side[1];
  const tip: Vec3 = [
    (a[0] + b[0]) / 2 +
      side[0] * leaflet +
      (forward[0] / forwardLength) * leaflet * FERN.LEAFLET_FORWARD,
    (a[1] + b[1]) / 2 - leaflet * FERN.LEAFLET_SAG,
    (a[2] + b[2]) / 2 +
      side[2] * leaflet +
      (forward[2] / forwardLength) * leaflet * FERN.LEAFLET_FORWARD,
  ];
  const start = geo.positions.length / 3;
  geo.positions.push(...a, ...b, ...tip);
  geo.normals.push(0, 1, 0, 0, 1, 0, side[0] * 0.35, 1, side[2] * 0.35);
  const h0 = FERN.UV_BASE + t0 * (1 - FERN.UV_BASE);
  geo.uvs.push(
    0,
    h0,
    0,
    FERN.UV_BASE + t1 * (1 - FERN.UV_BASE),
    0,
    Math.min(1, h0 + FERN.UV_TIP_BONUS),
  );
  geo.indices.push(start, start + 1, start + 2);
}

function pushFrond(geo: PlantGeometry, yaw: number, length: number, rise: number): void {
  const sideX = -Math.sin(yaw);
  const sideZ = Math.cos(yaw);
  for (let i = 0; i < FERN.SEGMENTS; i += 1) {
    const t0 = i / FERN.SEGMENTS;
    const t1 = (i + 1) / FERN.SEGMENTS;
    const a = frondPoint(yaw, length, rise, t0);
    const b = frondPoint(yaw, length, rise, t1);
    const leaflet =
      length * FERN.LEAFLET_SHARE * Math.sin(Math.PI * (0.12 + t0 * 0.85)) * (1 - t0 * 0.5);
    pushLeaflet(geo, a, b, [sideX, leaflet, sideZ], t0, t1);
    pushLeaflet(geo, a, b, [-sideX, leaflet, -sideZ], t0, t1);
  }
}

export function fernGeometry(): PlantGeometry {
  const geo = emptyPlantGeometry();
  for (let i = 0; i < FERN.FRONDS; i += 1) {
    const yaw = (i / FERN.FRONDS) * Math.PI * 2 + seededUnit(i + 40) * FERN.YAW_JITTER;
    pushFrond(
      geo,
      yaw,
      FERN.LENGTH_MIN_M + seededUnit(i + 41) * FERN.LENGTH_SPAN_M,
      FERN.RISE_MIN_M + seededUnit(i + 42) * FERN.RISE_SPAN_M,
    );
  }
  return geo;
}

export function lightShaftGeometry(sunDirection: Vec3): PlantGeometry {
  const geo = emptyPlantGeometry();
  const norm = Math.hypot(...sunDirection) || 1;
  const axis: Vec3 = [-sunDirection[0] / norm, -sunDirection[1] / norm, -sunDirection[2] / norm];
  const top: Vec3 = [axis[0] * SHAFT.LENGTH_M, axis[1] * SHAFT.LENGTH_M, axis[2] * SHAFT.LENGTH_M];
  for (const yaw of [0, Math.PI / 2]) {
    const sx = Math.cos(yaw) * SHAFT.HALF_WIDTH_M;
    const sz = Math.sin(yaw) * SHAFT.HALF_WIDTH_M;
    const start = geo.positions.length / 3;
    const flareX = sx * SHAFT.TOP_FLARE;
    const flareZ = sz * SHAFT.TOP_FLARE;
    geo.positions.push(
      -sx,
      0,
      -sz,
      sx,
      0,
      sz,
      top[0] + flareX,
      top[1],
      top[2] + flareZ,
      top[0] - flareX,
      top[1],
      top[2] - flareZ,
    );
    geo.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    geo.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    geo.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  return geo;
}
