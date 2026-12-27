/**
 * Amostras da superfície de um modelo do jogo: pontos sorteados, com a cor da textura ali. Delas
 * saem a casca leve das árvores (`light-model.mjs`) e a cor média das plantas baixas do tapete.
 */
export const SAMPLE_COUNT = 9_000;
export const COLOR_STEPS = 255;

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (v) => {
  const size = Math.hypot(...v) || 1;
  return v.map((part) => part / size);
};

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

/** Mesma conta de `standUpright` no jogo: pés no zero, centrada, altura 1. */
function uprightPoints({ positions }) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 1) {
    low[i % 3] = Math.min(low[i % 3], positions[i]);
    high[i % 3] = Math.max(high[i % 3], positions[i]);
  }
  const scale = 1 / Math.max(high[1] - low[1], Number.EPSILON);
  const center = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2];
  // O glTF usa a mão direita e o Babylon a esquerda: o carregador espelha X.
  return (index) => [
    -(positions[index * 3] - center[0]) * scale,
    (positions[index * 3 + 1] - center[1]) * scale,
    (positions[index * 3 + 2] - center[2]) * scale,
  ];
}

/** A placa de vídeo lê estas texturas em luz linear: as contas do shader partem desse valor. */
const LINEAR = { KNEE: 0.040_45, SLOPE: 12.92, OFFSET: 0.055, POWER: 2.4 };

function linearShare(byte) {
  const share = byte / COLOR_STEPS;
  if (share <= LINEAR.KNEE) return share / LINEAR.SLOPE;
  return ((share + LINEAR.OFFSET) / (1 + LINEAR.OFFSET)) ** LINEAR.POWER;
}

function texel({ width, height, rgba }, u, v) {
  const col = Math.min(width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * width)));
  const row = Math.min(height - 1, Math.max(0, Math.floor((v - Math.floor(v)) * height)));
  const at = (row * width + col) * 4;
  return [linearShare(rgba[at]), linearShare(rgba[at + 1]), linearShare(rgba[at + 2])];
}

/** Casca e folhas de um modelo de duas peças, com as folhas numa cor só (a paleta do jogo). */
export function joinTreeParts(bark, leaves, leafColor) {
  const shift = bark.positions.length / 3;
  return {
    image: bark.image,
    positions: Float32Array.from([...bark.positions, ...leaves.positions]),
    uvs: Float32Array.from([...bark.uvs, ...leaves.uvs]),
    indices: Uint32Array.from([...bark.indices, ...leaves.indices.map((index) => index + shift)]),
    leafFrom: bark.indices.length,
    leafColor,
  };
}

/** Pontos sorteados na superfície, com a cor da textura e a normal. */
export function sampleSurface(mesh) {
  const pointAt = uprightPoints(mesh);
  const triangles = [];
  let total = 0;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const corners = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    const [a, b, c] = corners.map((corner) => pointAt(corner));
    const normal = cross(sub(b, a), sub(c, a));
    const area = Math.hypot(...normal) / 2;
    total += area;
    const leaf = i >= (mesh.leafFrom ?? Infinity);
    triangles.push({
      corners,
      a,
      b,
      c,
      normal: unit(normal),
      until: total,
      leaf,
    });
  }
  const random = seededRandom(mesh.indices.length);
  const samples = [];
  let cursor = 0;
  for (let n = 0; n < SAMPLE_COUNT; n += 1) {
    const aim = ((n + random()) / SAMPLE_COUNT) * total;
    while (cursor < triangles.length - 1 && triangles[cursor].until < aim) cursor += 1;
    const { corners, a, b, c, normal, leaf } = triangles[cursor];
    const side = Math.sqrt(random());
    const share = random();
    const weights = [1 - side, side * (1 - share), side * share];
    const mix = (axis) => a[axis] * weights[0] + b[axis] * weights[1] + c[axis] * weights[2];
    const uv = (axis) =>
      corners.reduce((sum, corner, k) => sum + mesh.uvs[corner * 2 + axis] * weights[k], 0);
    samples.push({
      point: [mix(0), mix(1), mix(2)],
      normal,
      leaf,
      color: leaf ? mesh.leafColor : texel(mesh.image, uv(0), uv(1)),
    });
  }
  return { samples, areaShare: total / SAMPLE_COUNT };
}

/** Mesmo teste de casca do shader da folhagem (`shellIsBark`). */
export function isBark([r, g, b]) {
  const high = Math.max(r, g, b);
  const saturation = (high - Math.min(r, g, b)) / Math.max(high, 0.001);
  const brown = r >= g * 0.9 && g >= b && high < 0.58 && saturation < 0.8;
  const olive = g >= r * 0.9 && g > b * 1.15 && high < 0.48;
  return brown || olive || high < 0.2 || (saturation < 0.14 && high < 0.62);
}
