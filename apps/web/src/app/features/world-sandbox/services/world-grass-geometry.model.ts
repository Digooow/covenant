export interface PlantGeometry {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly indices: number[];
}

type Vec3 = readonly [number, number, number];

const BLADE = {
  SEGMENTS: 3,
  TIP_NARROW: 0.92,
  NORMAL_SIDE: 0.35,
  SPREAD_M: 0.24,
  HEIGHT_MIN_M: 0.16,
  HEIGHT_SPAN_M: 0.18,
  WIDTH_MIN_M: 0.012,
  WIDTH_SPAN_M: 0.008,
  LEAN_MIN_M: 0.05,
  LEAN_SPAN_M: 0.1,
} as const;

const FLOWER = {
  STEMS: 3,
  STEM_HEIGHT_M: 0.42,
  STEM_WIDTH_M: 0.008,
  PETALS: 5,
  PETAL_M: 0.038,
  CENTRE_LIFT: 0.15,
  PETAL_UV: 0.85,
} as const;

const FERN = {
  FRONDS: 7,
  SEGMENTS: 8,
  LENGTH_MIN_M: 0.55,
  LENGTH_SPAN_M: 0.3,
  RISE_MIN_M: 0.35,
  RISE_SPAN_M: 0.25,
  DROOP: 0.9,
  ARCH: 0.9,
  LEAFLET_SHARE: 0.13,
  LEAFLET_FORWARD: 0.35,
  LEAFLET_SAG: 0.25,
  UV_BASE: 0.25,
  UV_TIP_BONUS: 0.12,
  YAW_JITTER: 0.5,
  LIFT_M: 0.02,
} as const;

const SHAFT = {
  LENGTH_M: 9,
  HALF_WIDTH_M: 1.1,
  TOP_FLARE: 1.6,
} as const;

function emptyGeometry(): PlantGeometry {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

export function seededUnit(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export function pushBlade(
  geo: PlantGeometry,
  base: Vec3,
  size: Vec3,
  yaw: number,
  segments: number = BLADE.SEGMENTS,
): void {
  const [height, width, lean] = size;
  const start = geo.positions.length / 3;
  const dx = Math.cos(yaw);
  const dz = Math.sin(yaw);
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const half = width * (1 - t * BLADE.TIP_NARROW);
    const bend = lean * t * t;
    const cx = base[0] - dz * bend;
    const cz = base[2] + dx * bend;
    const y = base[1] + height * t;
    geo.positions.push(cx - dx * half, y, cz - dz * half, cx + dx * half, y, cz + dz * half);
    const nx = -dz * BLADE.NORMAL_SIDE;
    const nz = dx * BLADE.NORMAL_SIDE;
    geo.normals.push(nx, 1, nz, nx, 1, nz);
    geo.uvs.push(0, t, 0, t);
  }
  for (let i = 0; i < segments; i += 1) {
    const a = start + i * 2;
    geo.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

export function grassClumpGeometry(
  blades: number,
  widen = 1,
  segments: number = BLADE.SEGMENTS,
): PlantGeometry {
  const geo = emptyGeometry();
  for (let i = 0; i < blades; i += 1) {
    const radius = Math.sqrt(seededUnit(i + 1)) * BLADE.SPREAD_M * Math.sqrt(widen);
    const angle = seededUnit(i + 7) * Math.PI * 2;
    pushBlade(
      geo,
      [Math.cos(angle) * radius, 0, Math.sin(angle) * radius],
      [
        BLADE.HEIGHT_MIN_M + seededUnit(i + 13) * BLADE.HEIGHT_SPAN_M,
        (BLADE.WIDTH_MIN_M + seededUnit(i + 3) * BLADE.WIDTH_SPAN_M) * widen,
        BLADE.LEAN_MIN_M + seededUnit(i + 5) * BLADE.LEAN_SPAN_M,
      ],
      seededUnit(i + 21) * Math.PI,
      segments,
    );
  }
  return geo;
}

function pushHead(geo: PlantGeometry, top: Vec3): void {
  const centre = geo.positions.length / 3;
  geo.positions.push(top[0], top[1] + FLOWER.PETAL_M * FLOWER.CENTRE_LIFT, top[2]);
  geo.normals.push(0, 1, 0);
  geo.uvs.push(1, 1);
  for (let i = 0; i < FLOWER.PETALS; i += 1) {
    const angle = (i / FLOWER.PETALS) * Math.PI * 2;
    geo.positions.push(
      top[0] + Math.cos(angle) * FLOWER.PETAL_M,
      top[1],
      top[2] + Math.sin(angle) * FLOWER.PETAL_M,
    );
    geo.normals.push(0, 1, 0);
    geo.uvs.push(1, FLOWER.PETAL_UV);
  }
  for (let i = 0; i < FLOWER.PETALS; i += 1) {
    geo.indices.push(centre, centre + 1 + i, centre + 1 + ((i + 1) % FLOWER.PETALS));
  }
}

export function flowerGeometry(): PlantGeometry {
  const geo = grassClumpGeometry(FLOWER.STEMS);
  const base: Vec3 = [0.02, 0, 0.01];
  pushBlade(geo, base, [FLOWER.STEM_HEIGHT_M, FLOWER.STEM_WIDTH_M, 0.03], 0.4);
  pushHead(geo, [base[0], FLOWER.STEM_HEIGHT_M, base[2]]);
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
  geo.normals.push(0, 1, 0, 0, 1, 0, side[0] * BLADE.NORMAL_SIDE, 1, side[2] * BLADE.NORMAL_SIDE);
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
  const geo = emptyGeometry();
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
  const geo = emptyGeometry();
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
