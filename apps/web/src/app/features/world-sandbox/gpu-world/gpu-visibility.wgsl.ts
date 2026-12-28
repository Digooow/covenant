import { GPU_LEVEL_RULES } from './gpu-level.model';

export const GPU_CULL = {
  WORKGROUP: 64,
  /** Faixas de distância dentro de cada versão: a placa desenha de perto para longe. */
  BINS: 16,
  /** Uma faixa nova a cada `2^(1/2)` de distância, a partir de 4 m. */
  BINS_PER_OCTAVE: 2,
  NEAREST_BIN_M: 4,
  PARAM_FLOATS: 56,
  MODEL_FLOATS: 8,
  DRAW_INTS: 4,
  /** `drawIndexedIndirect`: índices, cópias, primeiro índice, vértice base e primeira cópia. */
  ARG_INTS: 5,
} as const;

/** Onde cada campo começa no bloco de parâmetros (em números de 4 bytes). */
export const PARAM_AT = {
  PLANES: 0,
  PREVIOUS_VIEW: 24,
  EYE: 40,
  FOCUS: 44,
  SIZES: 48,
  PYRAMID: 52,
} as const;

export const PARAMS_WGSL = /* wgsl */ `
struct Params {
  planes: array<vec4f, 6>,
  previousView: mat4x4f,
  eye: vec4f,       // xyz, pixels por metro a 1 m
  focus: vec4f,     // x e z do herói, raio da sombra, 1 / (2 × raio do planeta)
  sizes: vec4u,     // objetos, versões, malhas, 1 com a pirâmide do quadro anterior
  pyramid: vec4f,   // largura e altura do quadro anterior, níveis, cópias que cabem
};
struct Model {
  shape: vec4f,     // altura, centro da esfera, raio, alcance
  levels: vec4u,    // primeira versão, quantas, versão da sombra + 1, 1 = planta baixa, 2 = pedra
};
const BINS = ${GPU_CULL.BINS}u;
`;

/** Número com ponto, como o WGSL pede. */
export const wgslFloat = (value: number): string =>
  Number.isInteger(value) ? `${value}.0` : String(value);

/** Está na tela? Está atrás de algo que já foi desenhado? (pede `p` e `pyramid` declarados) */
export const VISIBILITY_WGSL = /* wgsl */ `
fn hiddenBefore(center: vec3f, radius: f32) -> bool {
  let clip = p.previousView * vec4f(center, 1.0);
  let nearW = clip.w - radius;
  if (p.sizes.w == 0u || nearW <= 1.0) { return false; }
  // Da esfera para a frente do objeto: a profundidade cresce com a distância, então o mais perto conta.
  let row = vec4f(p.previousView[0].z, p.previousView[1].z, p.previousView[2].z, p.previousView[3].z);
  let forward = vec3f(p.previousView[0].w, p.previousView[1].w, p.previousView[2].w);
  let nearZ = clip.z - radius * dot(row.xyz, forward);
  let sideX = length(vec3f(p.previousView[0].x, p.previousView[1].x, p.previousView[2].x)) * radius / nearW;
  let sideY = length(vec3f(p.previousView[0].y, p.previousView[1].y, p.previousView[2].y)) * radius / nearW;
  let mid = clip.xy / clip.w;
  let low = (mid - vec2f(sideX, sideY)) * 0.5 + 0.5;
  let high = (mid + vec2f(sideX, sideY)) * 0.5 + 0.5;
  // O que encosta na borda não foi visto inteiro no quadro anterior.
  if (any(low <= vec2f(0.0)) || any(high >= vec2f(1.0))) { return false; }
  let start = low * p.pyramid.xy;
  let end = high * p.pyramid.xy;
  let widest = max(end.x - start.x, end.y - start.y);
  let level = u32(clamp(ceil(log2(max(widest, 2.0))) - 1.0, 0.0, p.pyramid.z - 1.0));
  let texel = f32(2u << level);
  let a = vec2i(start / texel);
  let b = vec2i(end / texel);
  let farthest = max(
    max(textureLoad(pyramid, a, level).r, textureLoad(pyramid, b, level).r),
    max(textureLoad(pyramid, vec2i(a.x, b.y), level).r, textureLoad(pyramid, vec2i(b.x, a.y), level).r));
  return nearZ / nearW > farthest;
}

fn onScreen(center: vec3f, radius: f32) -> bool {
  for (var i = 0u; i < 6u; i++) {
    if (dot(p.planes[i].xyz, center) + p.planes[i].w < -radius) { return false; }
  }
  return true;
}

// Versão pelo tamanho na tela (pede a tabela levels).
fn levelFor(model: Model, sizePx: f32) -> u32 {
  let last = model.levels.x + model.levels.y - 1u;
  for (var i = model.levels.x; i < last; i++) {
    if (sizePx >= bitcast<f32>(levels[i].x)) { return i; }
  }
  return last;
}

// Faixa de distância dentro da versão: a placa desenha de perto para longe.
fn bucketFor(slot: u32, distance: f32) -> u32 {
  let near = log2(max(distance / ${wgslFloat(GPU_CULL.NEAREST_BIN_M)}, 1.0)) * ${wgslFloat(GPU_CULL.BINS_PER_OCTAVE)};
  return slot * BINS + min(u32(near), BINS - 1u);
}

// Cada objeto troca num tamanho próprio, e a planta baixa vista de cima conta menos.
fn seenSize(sizePx: f32, roll: f32, low: bool, gap: vec3f, distance: f32) -> f32 {
  let spread = sizePx * (${wgslFloat(1 - GPU_LEVEL_RULES.SPREAD / 2)} + ${wgslFloat(GPU_LEVEL_RULES.SPREAD)} * roll);
  if (!low) { return spread; }
  return spread * (1.0 - ${wgslFloat(1 - GPU_LEVEL_RULES.FROM_ABOVE_SHARE)} * clamp(-gap.y / distance, 0.0, 1.0));
}
`;

/** 2º passo: soma as contagens, reserva um trecho por versão e escreve os números de cada desenho. */
export const ARRANGE_WGSL = /* wgsl */ `
${PARAMS_WGSL}
struct Draw { slot: u32, indices: u32, firstIndex: u32, baseVertex: u32 };
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> counts: array<u32>;
@group(0) @binding(2) var<storage, read_write> cursors: array<u32>;
@group(0) @binding(3) var<storage, read> draws: array<Draw>;
@group(0) @binding(4) var<storage, read_write> args: array<u32>;

@compute @workgroup_size(1)
fn main() {
  var next = 0u;
  for (var slot = 0u; slot < p.sizes.y; slot++) {
    let first = next;
    for (var bin = 0u; bin < BINS; bin++) {
      cursors[slot * BINS + bin] = next;
      next += counts[slot * BINS + bin];
    }
    let room = u32(p.pyramid.w);
    counts[slot * BINS] = first;
    counts[slot * BINS + 1u] = min(next, room) - min(first, room);
  }
  for (var i = 0u; i < p.sizes.z; i++) {
    let draw = draws[i];
    let at = i * ${GPU_CULL.ARG_INTS}u;
    args[at] = draw.indices;
    args[at + 1u] = counts[draw.slot * BINS + 1u];
    args[at + 2u] = draw.firstIndex;
    args[at + 3u] = draw.baseVertex;
    args[at + 4u] = counts[draw.slot * BINS];
  }
}
`;

/** Pirâmide: cada ponto guarda o que está mais longe entre os quatro de baixo (nada tapado por engano). */
export function pyramidFirstWgsl(samples: number): string {
  const source = samples > 1 ? 'texture_depth_multisampled_2d' : 'texture_depth_2d';
  return /* wgsl */ `
@group(0) @binding(0) var source: ${source};
@group(0) @binding(1) var target_: texture_storage_2d<r32float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let limit = textureDimensions(source);
  var farthest = 0.0;
  let base = id.xy * 2u;
  if (all(base < limit)) {
    for (var i = 0u; i < 4u; i++) {
      let at = min(base + vec2u(i & 1u, i >> 1u), limit - 1u);
      for (var s = 0; s < ${samples}; s++) { farthest = max(farthest, textureLoad(source, at, s)); }
    }
  } else { farthest = 1.0; }
  textureStore(target_, id.xy, vec4f(farthest));
}
`;
}

export const PYRAMID_NEXT_WGSL = /* wgsl */ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var target_: texture_storage_2d<r32float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= textureDimensions(target_))) { return; }
  let base = vec2i(id.xy) * 2;
  let farthest = max(
    max(textureLoad(source, base, 0).r, textureLoad(source, base + vec2i(1, 0), 0).r),
    max(textureLoad(source, base + vec2i(0, 1), 0).r, textureLoad(source, base + vec2i(1, 1), 0).r));
  textureStore(target_, id.xy, vec4f(farthest));
}
`;
