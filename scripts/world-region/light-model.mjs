import {
  COLOR_STEPS,
  SAMPLE_COUNT,
  cross,
  isBark,
  sampleSurface,
  sub,
  unit,
} from './model-surface.mjs';

/**
 * Versão 3D leve de uma árvore, pedra ou arbusto: em vez de foto, uma casca de poucos triângulos
 * moldada sobre a copa do modelo de verdade (cada vértice para na superfície dela) e pintada com
 * a cor da textura naquele ponto, mais um tronco fino. Tem volume de qualquer ângulo.
 */
const TRUNK = { SIDES: 5, TOP_SHARE: 0.62, KEEP_SAMPLES: 40, MAX_RADIUS: 0.05 };
/** A copa de verdade tem folhas saindo da casca do modelo: a casca leve fica um pouco para fora. */
const LEAF_PUSH = 1.12;
const REACH_QUANTILE = 0.92;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const ICOSAHEDRON = {
  points: [
    [-1, GOLDEN, 0],
    [1, GOLDEN, 0],
    [-1, -GOLDEN, 0],
    [1, -GOLDEN, 0],
    [0, -1, GOLDEN],
    [0, 1, GOLDEN],
    [0, -1, -GOLDEN],
    [0, 1, -GOLDEN],
    [GOLDEN, 0, -1],
    [GOLDEN, 0, 1],
    [-GOLDEN, 0, -1],
    [-GOLDEN, 0, 1],
  ].map((point) => unit(point)),
  faces:
    '0,11,5 0,5,1 0,1,7 0,7,10 0,10,11 1,5,9 5,11,4 11,10,2 10,7,6 7,1,8 3,9,4 3,4,2 3,2,6 3,6,8 3,8,9 4,9,5 2,4,11 6,2,10 8,6,7 9,8,1'
      .split(' ')
      .map((face) => face.split(',').map(Number)),
};
const OCTAHEDRON = {
  points: [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 0, -1],
    [0, -1, 0],
  ],
  faces: '0,2,1 0,3,2 0,4,3 0,1,4 5,1,2 5,2,3 5,3,4 5,4,1'
    .split(' ')
    .map((face) => face.split(',').map(Number)),
};

function subdivide({ points, faces }) {
  const next = [...points];
  const middles = new Map();
  const middle = (a, b) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (!middles.has(key)) {
      middles.set(key, next.length);
      next.push(unit(points[a].map((value, axis) => value + points[b][axis])));
    }
    return middles.get(key);
  };
  const split = faces.flatMap(([a, b, c]) => {
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    return [
      [a, ab, ca],
      [b, bc, ab],
      [c, ca, bc],
      [ab, bc, ca],
    ];
  });
  return { points: next, faces: split };
}

/** Do mais detalhado ao mais leve. */
const SPHERES = {
  320: subdivide(subdivide(ICOSAHEDRON)),
  80: subdivide(ICOSAHEDRON),
  20: ICOSAHEDRON,
  8: OCTAHEDRON,
};

function boxOf(samples) {
  const axes = [0, 1, 2].map((axis) => {
    const values = samples.map((sample) => sample.point[axis]).sort((a, b) => a - b);
    return [values[Math.floor(values.length * 0.01)], values[Math.ceil(values.length * 0.99) - 1]];
  });
  return {
    center: axes.map(([low, high]) => (low + high) / 2),
    half: axes.map(([low, high]) => Math.max((high - low) / 2, 0.02)),
  };
}

/** Raio e cor da superfície em cada direção, no espaço da caixa do volume (vira quase uma esfera). */
function shrinkWrap(samples, sphere) {
  const { center, half } = boxOf(samples);
  const rays = samples.map(({ point, color }) => {
    const local = point.map((value, axis) => (value - center[axis]) / half[axis]);
    return { reach: Math.hypot(...local), dir: unit(local), color };
  });
  const spacing = Math.sqrt((4 * Math.PI) / sphere.points.length);
  return sphere.points.map((dir) => {
    let cone = Math.cos(spacing * 0.62);
    let hits = rays.filter((ray) => dot(ray.dir, dir) > cone);
    while (hits.length < 12 && cone > -1) {
      cone -= 0.12;
      const wider = cone;
      hits = rays.filter((ray) => dot(ray.dir, dir) > wider);
    }
    hits.sort((a, b) => a.reach - b.reach);
    const reach = hits[Math.floor((hits.length - 1) * REACH_QUANTILE)].reach;
    const outer = hits.slice(Math.floor(hits.length * 0.35));
    const color = [0, 1, 2].map(
      (axis) => outer.reduce((sum, hit) => sum + hit.color[axis], 0) / outer.length,
    );
    return {
      point: dir.map((value, axis) => center[axis] + value * reach * half[axis] * LEAF_PUSH),
      color,
    };
  });
}

function smoothNormals(points, faces) {
  const sums = points.map(() => [0, 0, 0]);
  for (const face of faces) {
    const [a, b, c] = face.map((index) => points[index]);
    const normal = cross(sub(b, a), sub(c, a));
    for (const index of face) sums[index] = sums[index].map((value, k) => value + normal[k]);
  }
  return sums.map((sum) => unit(sum));
}

function trunkTube(samples, crownBase) {
  const bark = samples.filter(({ point }) => point[1] < crownBase * 0.8);
  if (bark.length < TRUNK.KEEP_SAMPLES) return null;
  const mean = (read) => bark.reduce((sum, sample) => sum + read(sample), 0) / bark.length;
  const x = mean(({ point }) => point[0]);
  const z = mean(({ point }) => point[2]);
  const spread = bark
    .map(({ point }) => Math.hypot(point[0] - x, point[2] - z))
    .sort((a, b) => a - b);
  const radius = Math.min(TRUNK.MAX_RADIUS, spread[Math.floor(spread.length / 2)]);
  const color = [0, 1, 2].map((axis) => mean((sample) => sample.color[axis]));
  const points = [];
  const faces = [];
  const top = Math.max(crownBase, TRUNK.TOP_SHARE * 0.8);
  for (let side = 0; side < TRUNK.SIDES; side += 1) {
    const angle = (side / TRUNK.SIDES) * Math.PI * 2;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    points.push(
      [x + c * radius, 0, z + s * radius],
      [x + c * radius * 0.7, top, z + s * radius * 0.7],
    );
    const next = (side + 1) % TRUNK.SIDES;
    faces.push([side * 2, side * 2 + 1, next * 2], [next * 2, side * 2 + 1, next * 2 + 1]);
  }
  return { points, faces, color, axis: [x, z] };
}

const round = (value, digits = 3) => Number(value.toFixed(digits));

/**
 * Um nível: `positions`, `normals` (de -1 a 1), `colors` (0 a 255) e `indices`. `leafy` = 1 na copa
 * (o shader recorta a borda como folhas) e 0 no tronco e na pedra.
 */
function buildLevel(crownSamples, triangles, trunk, leafy) {
  const sphere = SPHERES[triangles];
  const wrap = shrinkWrap(crownSamples, sphere);
  const points = wrap.map((vertex) => vertex.point);
  const normals = smoothNormals(points, sphere.faces);
  const colors = wrap.map((vertex) => vertex.color);
  const soft = points.map(() => leafy);
  const faces = [...sphere.faces];
  if (trunk) {
    const base = points.length;
    points.push(...trunk.points);
    normals.push(
      ...trunk.points.map(([x, , z]) => unit([x - trunk.axis[0], 0, z - trunk.axis[1]])),
    );
    colors.push(...trunk.points.map(() => trunk.color));
    soft.push(...trunk.points.map(() => 0));
    faces.push(...trunk.faces.map((face) => face.map((index) => index + base)));
  }
  return {
    positions: points.flat().map((value) => round(value)),
    normals: normals.flat().map((value) => round(value, 2)),
    colors: colors.flatMap((color, index) => [
      ...color.map((value) => Math.round(value * COLOR_STEPS)),
      soft[index],
    ]),
    indices: faces.flat(),
  };
}

export function buildLightTree(mesh, crownFrom) {
  const { samples } = sampleSurface(mesh);
  const isLeaf = mesh.leafColor ? ({ leaf }) => leaf : ({ color }) => !isBark(color);
  const leaves = samples.filter((sample) => sample.point[1] > crownFrom && isLeaf(sample));
  const crown =
    leaves.length > SAMPLE_COUNT * 0.2 ? leaves : samples.filter((s) => s.point[1] > crownFrom);
  const heights = crown.map(({ point }) => point[1]).sort((a, b) => a - b);
  const trunk = trunkTube(samples, heights[Math.floor(heights.length * 0.05)]);
  return [
    buildLevel(crown, 320, trunk, 1),
    buildLevel(crown, 80, trunk, 1),
    buildLevel(crown, 20, null, 1),
  ];
}

export function buildLightSolid(mesh, leafy) {
  const { samples } = sampleSurface(mesh);
  return [buildLevel(samples, 20, null, leafy), buildLevel(samples, 8, null, leafy)];
}

/** Medidas de uma planta baixa para o tapete de longe (altura 1): cor média e área vista de cima e de lado. */
export function measurePlant(mesh) {
  const { samples, areaShare } = sampleSurface(mesh);
  const color = [0, 1, 2].map(
    (axis) => samples.reduce((sum, sample) => sum + sample.color[axis], 0) / samples.length,
  );
  const { half } = boxOf(samples);
  const box = {
    top: half[0] * half[2] * 4,
    side: (half[0] + half[2]) * 2 * half[1],
  };
  let top = 0;
  let side = 0;
  for (const { normal } of samples) {
    top += Math.abs(normal[1]) * areaShare * 0.5;
    side += (Math.hypot(normal[0], normal[2]) * areaShare) / Math.PI;
  }
  return {
    color,
    topArea: Math.min(top, box.top),
    sideArea: Math.min(side, box.side),
  };
}
