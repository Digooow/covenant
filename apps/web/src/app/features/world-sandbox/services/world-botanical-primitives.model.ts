export interface PlantGeometry {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly indices: number[];
}

export type Vec3 = readonly [number, number, number];
export type Uv2 = readonly [number, number];

export interface LeafShape {
  readonly yaw: number;
  readonly length: number;
  readonly width: number;
  readonly arch: number;
  readonly droop: number;
  readonly paint?: number;
}

export interface PetalShape {
  readonly yaw: number;
  readonly pitch: number;
  readonly length: number;
  readonly width: number;
  readonly cup: number;
  readonly paint: number;
}

export interface DomeShape {
  readonly radius: number;
  readonly height: number;
  readonly segments: number;
  readonly paint: number;
}

export interface BlossomHeadSpec {
  readonly petals: number;
  readonly radius: number;
  readonly pitch: number;
  readonly cup: number;
  readonly petalPaint: number;
  readonly centerPaint: number;
}

export function seededUnit(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

const BLADE_TIP_NARROW = 0.92;
const BLADE_NORMAL_SIDE = 0.42;

export function emptyPlantGeometry(): PlantGeometry {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function normalized(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function pushTriangle(
  geo: PlantGeometry,
  verts: readonly [Vec3, Vec3, Vec3],
  uvs: readonly [Uv2, Uv2, Uv2],
): void {
  const [a, b, c] = verts;
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const abz = b[2] - a[2];
  const acx = c[0] - a[0];
  const acy = c[1] - a[1];
  const acz = c[2] - a[2];
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const [ux, uy, uz] = normalized(nx, ny, nz);
  const base = geo.positions.length / 3;
  geo.positions.push(...a, ...b, ...c);
  geo.normals.push(ux, uy, uz, ux, uy, uz, ux, uy, uz);
  geo.uvs.push(...uvs[0], ...uvs[1], ...uvs[2]);
  geo.indices.push(base, base + 1, base + 2);
}

export function pushArchedBlade(
  geo: PlantGeometry,
  base: Vec3,
  size: Vec3,
  yaw: number,
  segments = 3,
  uvPaint = 0,
): void {
  const [height, width, lean] = size;
  const start = geo.positions.length / 3;
  const dx = Math.cos(yaw);
  const dz = Math.sin(yaw);
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const half = width * (1 - t * BLADE_TIP_NARROW);
    const bend = lean * t * t;
    const cx = base[0] - dz * bend;
    const cz = base[2] + dx * bend;
    const y = base[1] + height * t;
    geo.positions.push(cx - dx * half, y, cz - dz * half, cx + dx * half, y, cz + dz * half);
    const [nx, ny, nz] = normalized(-dz * BLADE_NORMAL_SIDE, 1, dx * BLADE_NORMAL_SIDE);
    geo.normals.push(nx, ny, nz, nx, ny, nz);
    geo.uvs.push(uvPaint, t, uvPaint, t);
  }
  for (let i = 0; i < segments; i += 1) {
    const a = start + i * 2;
    geo.indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

export function pushCrossedStem(
  geo: PlantGeometry,
  base: Vec3,
  spec: readonly [height: number, width: number, lean: number, yaw: number],
): Vec3 {
  const [height, width, lean, yaw] = spec;
  pushArchedBlade(geo, base, [height, width, lean], yaw, 3, 0);
  pushArchedBlade(geo, base, [height, width, lean], yaw + Math.PI / 2, 3, 0);
  return [base[0] - Math.sin(yaw) * lean, base[1] + height, base[2] + Math.cos(yaw) * lean];
}

export function pushCurvedLeaf(geo: PlantGeometry, origin: Vec3, shape: LeafShape): void {
  const paint = shape.paint ?? 0;
  const fx = Math.cos(shape.yaw);
  const fz = Math.sin(shape.yaw);
  const sx = -fz;
  const sz = fx;
  const steps = 3;
  const centerPts: Vec3[] = [];
  const leftPts: Vec3[] = [];
  const rightPts: Vec3[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const reach = shape.length * t;
    const y = origin[1] + shape.arch * Math.sin(t * Math.PI * 0.72) - shape.droop * t * t;
    const cx = origin[0] + fx * reach;
    const cz = origin[2] + fz * reach;
    const w = shape.width * Math.sin(Math.pow(t, 0.7) * Math.PI * 0.92);
    const ridgeLift = w * 0.24;
    centerPts.push([cx, y + ridgeLift * 0.35, cz]);
    leftPts.push([cx + sx * w, y + ridgeLift, cz + sz * w]);
    rightPts.push([cx - sx * w, y + ridgeLift, cz - sz * w]);
  }
  for (let i = 0; i < steps; i += 1) {
    const uv0: Uv2 = [paint, 0.15 + (i / steps) * 0.65];
    const uv1: Uv2 = [paint, 0.15 + ((i + 1) / steps) * 0.65];
    const c0 = centerPts[i] ?? origin;
    const c1 = centerPts[i + 1] ?? origin;
    const l0 = leftPts[i] ?? origin;
    const l1 = leftPts[i + 1] ?? origin;
    const r0 = rightPts[i] ?? origin;
    const r1 = rightPts[i + 1] ?? origin;
    pushTriangle(geo, [c0, l0, c1], [uv0, uv0, uv1]);
    pushTriangle(geo, [l0, l1, c1], [uv0, uv1, uv1]);
    pushTriangle(geo, [c0, c1, r0], [uv0, uv1, uv0]);
    pushTriangle(geo, [r0, c1, r1], [uv0, uv1, uv1]);
  }
}

export function pushSculptedPetal(geo: PlantGeometry, origin: Vec3, shape: PetalShape): void {
  const { yaw, pitch, length, width, cup, paint } = shape;
  const fx = Math.cos(yaw) * Math.cos(pitch);
  const fy = Math.sin(pitch);
  const fz = Math.sin(yaw) * Math.cos(pitch);
  const sx = -Math.sin(yaw);
  const sz = Math.cos(yaw);
  const mReach = length * 0.54;
  const midY = origin[1] + fy * mReach - cup * 0.25;
  const tipY = origin[1] + fy * length + cup * 0.6;
  const edgeLift = cup * 0.45;
  const midC: Vec3 = [origin[0] + fx * mReach, midY, origin[2] + fz * mReach];
  const midL: Vec3 = [midC[0] + sx * width * 0.62, midY + edgeLift, midC[2] + sz * width * 0.62];
  const midR: Vec3 = [midC[0] - sx * width * 0.62, midY + edgeLift, midC[2] - sz * width * 0.62];
  const tipC: Vec3 = [origin[0] + fx * length, tipY, origin[2] + fz * length];
  const tipL: Vec3 = [
    tipC[0] + sx * width * 0.28,
    tipY + edgeLift * 0.5,
    tipC[2] + sz * width * 0.28,
  ];
  const tipR: Vec3 = [
    tipC[0] - sx * width * 0.28,
    tipY + edgeLift * 0.5,
    tipC[2] - sz * width * 0.28,
  ];
  const uvBase: Uv2 = [paint, 0.55];
  const uvMid: Uv2 = [paint, 0.8];
  const uvTip: Uv2 = [paint, 1];
  pushTriangle(geo, [origin, midL, midC], [uvBase, uvMid, uvMid]);
  pushTriangle(geo, [origin, midC, midR], [uvBase, uvMid, uvMid]);
  pushTriangle(geo, [midL, tipL, tipC], [uvMid, uvTip, uvTip]);
  pushTriangle(geo, [midL, tipC, midC], [uvMid, uvTip, uvMid]);
  pushTriangle(geo, [midC, tipC, tipR], [uvMid, uvTip, uvTip]);
  pushTriangle(geo, [midC, tipR, midR], [uvMid, uvTip, uvMid]);
}

export function pushDomedDisk(geo: PlantGeometry, centre: Vec3, shape: DomeShape): void {
  const { radius, height, segments, paint } = shape;
  const apexIdx = geo.positions.length / 3;
  geo.positions.push(centre[0], centre[1] + height, centre[2]);
  geo.normals.push(0, 1, 0);
  geo.uvs.push(paint, 1);

  const midRadius = radius * 0.62;
  const midY = centre[1] + height * 0.65;
  const midStart = geo.positions.length / 3;
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    geo.positions.push(centre[0] + cx * midRadius, midY, centre[2] + cz * midRadius);
    const [nx, ny, nz] = normalized(cx * 0.5, 0.86, cz * 0.5);
    geo.normals.push(nx, ny, nz);
    geo.uvs.push(paint, 0.85);
  }

  const rimStart = geo.positions.length / 3;
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    geo.positions.push(centre[0] + cx * radius, centre[1], centre[2] + cz * radius);
    const [nx, ny, nz] = normalized(cx * 0.85, 0.45, cz * 0.85);
    geo.normals.push(nx, ny, nz);
    geo.uvs.push(paint, 0.62);
  }

  for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments;
    geo.indices.push(
      apexIdx,
      midStart + i,
      midStart + next,
      midStart + i,
      rimStart + i,
      rimStart + next,
      midStart + i,
      rimStart + next,
      midStart + next,
    );
  }
}

export function pushRosette(
  geo: PlantGeometry,
  leaves: number,
  size: readonly [length: number, width: number, arch: number, droop: number],
  seed: number,
  paint = 0,
): void {
  const [length, width, arch, droop] = size;
  for (let i = 0; i < leaves; i += 1) {
    const yaw = (i / leaves) * Math.PI * 2 + seededUnit(seed + i) * 0.55;
    const scale = 0.8 + seededUnit(seed + 20 + i) * 0.4;
    pushCurvedLeaf(geo, [0, 0.005, 0], {
      yaw,
      length: length * scale,
      width,
      arch: arch * scale,
      droop,
      paint,
    });
  }
}

export function pushBlossomHead(geo: PlantGeometry, top: Vec3, spec: BlossomHeadSpec): void {
  const { petals, radius, pitch, cup, petalPaint, centerPaint } = spec;
  for (let i = 0; i < petals; i += 1) {
    const yaw = (i / petals) * Math.PI * 2 + seededUnit(i + 77) * 0.14;
    pushSculptedPetal(geo, top, {
      yaw,
      pitch,
      length: radius,
      width: radius * 0.44,
      cup,
      paint: petalPaint,
    });
  }
  pushDomedDisk(geo, [top[0], top[1] + 0.002, top[2]], {
    radius: radius * 0.34,
    height: radius * 0.24,
    segments: 8,
    paint: centerPaint,
  });
}
