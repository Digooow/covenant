import { GRASS_GROUND_MERGE } from '../services/world-ground-tone';
import { GPU_CLUMP } from './gpu-clump.model';
import { PARAMS_WGSL, VISIBILITY_WGSL, wgslFloat } from './gpu-visibility.wgsl';

/** Daqui em diante a grama já tem a cor do chão: o que não chega a este tamanho não muda a imagem. */
const SAME_AS_GROUND_PX = 1.5;

const CLUMP = /* wgsl */ `
${PARAMS_WGSL}
struct Clump {
  turn: u32,        // cos e sen com o tamanho no chão
  lift: u32,        // altura e tipo
  x: f32, y: f32, z: f32,
  tint: u32,
};
const EMPTY = ${GPU_CLUMP.EMPTY}u;
`;

/** Percorre só os blocos dos ladrilhos na tela: tufo a tufo, está na tela? tapado? em que versão? */
export const GRASS_CULL_WGSL = /* wgsl */ `
${CLUMP}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> clumps: array<Clump>;
@group(0) @binding(2) var<storage, read> models: array<Model>;
@group(0) @binding(3) var<storage, read> levels: array<vec2u>;
@group(0) @binding(4) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> choices: array<u32>;
@group(0) @binding(6) var pyramid: texture_2d<f32>;
@group(0) @binding(7) var<storage, read> blocks: array<u32>;

${VISIBILITY_WGSL}
@compute @workgroup_size(${GPU_CLUMP.BLOCK})
fn main(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) offset: u32,
) {
  choices[id.x] = 0u;
  let clump = clumps[blocks[group.x] * ${GPU_CLUMP.BLOCK}u + offset];
  let kind = clump.lift >> 16u;
  if (kind == EMPTY) { return; }
  let model = models[kind];
  let turn = unpack2x16snorm(clump.turn) * ${wgslFloat(GPU_CLUMP.SPREAD_MAX)};
  let lift = unpack2x16snorm(clump.lift).x * ${wgslFloat(GPU_CLUMP.LIFT_MAX)};
  let root = vec3f(clump.x, clump.y, clump.z);
  let flatGap = root.xz - p.eye.xz;
  var center = root + vec3f(0.0, model.shape.y * lift, 0.0);
  center.y -= dot(flatGap, flatGap) * p.focus.w;
  let gap = center - p.eye.xyz;
  let distance = max(length(gap), 0.1);
  // De longe o shader alarga a lâmina: a folga cresce com a distância.
  let radius = model.shape.z * max(length(turn), lift) + distance * 0.002;
  if (!onScreen(center, radius) || hiddenBefore(center, radius)) { return; }
  let roll = fract(sin(dot(root.xz, vec2f(12.9898, 78.233))) * 43758.5453);
  let sizePx = seenSize(model.shape.x * lift * p.eye.w / distance, roll, true, gap, distance);
  if (distance > ${wgslFloat(GRASS_GROUND_MERGE.MERGE_END_M)} && sizePx < ${wgslFloat(SAME_AS_GROUND_PX)}) { return; }
  let bucket = bucketFor(levels[levelFor(model, sizePx)].y, distance);
  atomicAdd(&counts[bucket], 1u);
  choices[id.x] = bucket + 1u;
}
`;

/** Copia o registro de cada tufo visível para o lugar da malha dele. */
export const GRASS_EMIT_WGSL = /* wgsl */ `
${CLUMP}
@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> clumps: array<Clump>;
@group(0) @binding(2) var<storage, read> choices: array<u32>;
@group(0) @binding(3) var<storage, read_write> cursors: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> visible: array<Clump>;
@group(0) @binding(5) var<storage, read> blocks: array<u32>;

@compute @workgroup_size(${GPU_CLUMP.BLOCK})
fn main(
  @builtin(global_invocation_id) id: vec3u,
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) offset: u32,
) {
  let choice = choices[id.x];
  if (choice == 0u) { return; }
  let at = atomicAdd(&cursors[choice - 1u], 1u);
  if (at < u32(p.pyramid.w)) { visible[at] = clumps[blocks[group.x] * ${GPU_CLUMP.BLOCK}u + offset]; }
}
`;
