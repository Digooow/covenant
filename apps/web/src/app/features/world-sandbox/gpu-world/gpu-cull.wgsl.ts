import { GPU_LEVEL_RULES } from './gpu-level.model';
import { GPU_OBJECT } from './gpu-object.model';
import { GPU_CULL, PARAMS_WGSL, VISIBILITY_WGSL, wgslFloat } from './gpu-visibility.wgsl';

const OBJECT = /* wgsl */ `
${PARAMS_WGSL}
struct WorldObject {
  place: vec4f,     // xyz, tamanho
  turn: vec2f,      // cos, sen
  model: u32,
  roll: f32,
};
const NONE = ${GPU_OBJECT.NONE}u;
`;

/** 1º passo: cada objeto aparece? em que versão? Conta por versão e por faixa de distância. */
export const CULL_WGSL = /* wgsl */ `
${OBJECT}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> objects: array<WorldObject>;
@group(0) @binding(2) var<storage, read> models: array<Model>;
@group(0) @binding(3) var<storage, read> levels: array<vec2u>; // tamanho mínimo (px) e versão
@group(0) @binding(4) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> choices: array<vec2u>;
@group(0) @binding(6) var pyramid: texture_2d<f32>;

${VISIBILITY_WGSL}
@compute @workgroup_size(${GPU_CULL.WORKGROUP})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let at = id.x;
  if (at >= p.sizes.x) { return; }
  let object = objects[at];
  choices[at] = vec2u(0u);
  if (object.model == NONE) { return; }
  let model = models[object.model];
  let scale = object.place.w;
  let flatGap = object.place.xz - p.eye.xz;
  var center = object.place.xyz + vec3f(0.0, model.shape.y * scale, 0.0);
  center.y -= dot(flatGap, flatGap) * p.focus.w;
  let radius = model.shape.z * scale;
  let heroGap = object.place.xz - p.focus.xy;
  if (model.levels.z > 0u && dot(heroGap, heroGap) < p.focus.z * p.focus.z) {
    let bucket = (model.levels.z - 1u) * BINS;
    atomicAdd(&counts[bucket], 1u);
    choices[at].y = bucket + 1u;
  }
  // O alcance do miúdo conta da câmera e muda de objeto para objeto: nada troca em volta do herói.
  let reach = model.shape.w * (${wgslFloat(1 - GPU_LEVEL_RULES.REACH_SPREAD)} + ${wgslFloat(2 * GPU_LEVEL_RULES.REACH_SPREAD)} * object.roll);
  if (dot(flatGap, flatGap) > reach * reach || !onScreen(center, radius)) { return; }
  let gap = center - p.eye.xyz;
  let distance = max(length(gap), 0.1);
  let sizePx = seenSize(
    model.shape.x * scale * p.eye.w / distance, object.roll, model.levels.w == 1u, gap, distance);
  if (model.levels.w == 2u && sizePx < ${wgslFloat(GPU_LEVEL_RULES.STONE_MIN_PX)}) { return; }
  if (hiddenBefore(center, radius)) { return; }
  let slot = levels[levelFor(model, sizePx)].y;
  let bucket = bucketFor(slot, distance);
  atomicAdd(&counts[bucket], 1u);
  choices[at].x = bucket + 1u;
}
`;

/** 3º passo: grava a matriz de cada objeto visível no lugar reservado. */
export const EMIT_WGSL = /* wgsl */ `
${OBJECT}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> objects: array<WorldObject>;
@group(0) @binding(2) var<storage, read> choices: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> cursors: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> matrices: array<mat4x4f>;

fn place(bucket: u32, matrix: mat4x4f) {
  let at = atomicAdd(&cursors[bucket - 1u], 1u);
  if (at < arrayLength(&matrices)) { matrices[at] = matrix; }
}

@compute @workgroup_size(${GPU_CULL.WORKGROUP})
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.sizes.x) { return; }
  let choice = choices[id.x];
  if (choice.x + choice.y == 0u) { return; }
  let object = objects[id.x];
  let turn = object.turn * object.place.w;
  let matrix = mat4x4f(
    vec4f(turn.x, 0.0, -turn.y, 0.0),
    vec4f(0.0, object.place.w, 0.0, 0.0),
    vec4f(turn.y, 0.0, turn.x, 0.0),
    vec4f(object.place.xyz, 1.0));
  if (choice.x > 0u) { place(choice.x, matrix); }
  if (choice.y > 0u) { place(choice.y, matrix); }
}
`;
