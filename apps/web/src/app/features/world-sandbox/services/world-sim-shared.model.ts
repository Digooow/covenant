import type { AvatarLocomotion } from '@covenant/shared';

/**
 * Canal de memória compartilhada (`SharedArrayBuffer` com fallback automático para `ArrayBuffer`)
 * entre a thread de render e o worker de simulação (`sim-1`).
 * Double-buffering lock-free: o worker escreve no plano inativo e vira `ACTIVE_PLANE` atomicamente.
 */
export const SIM_HEADER_INTS = 16;
export const SIM_LOCAL_FLOATS = 4;
export const SIM_ACTOR_STRIDE = 8;
export const SIM_DEFAULT_MAX_ACTORS = 256;

const HEADER_IDX_ACTIVE_PLANE = 0;
const HEADER_IDX_GENERATION = 1;
const HEADER_IDX_COUNT_PLANE_0 = 2;
const HEADER_IDX_COUNT_PLANE_1 = 3;
const HEADER_IDX_LOCAL_SEQ = 4;
const HEADER_IDX_TICK_MS_INT = 5;

const LOCAL_OFFSET_BYTES = SIM_HEADER_INTS * Int32Array.BYTES_PER_ELEMENT;
const PLANE_0_OFFSET_BYTES = LOCAL_OFFSET_BYTES + SIM_LOCAL_FLOATS * Float32Array.BYTES_PER_ELEMENT;

const LOCOMOTION_ORDER: readonly AvatarLocomotion[] = ['idle', 'walk', 'run', 'jump', 'fall'];

export function encodeLocomotion(locomotion: AvatarLocomotion): number {
  return Math.max(LOCOMOTION_ORDER.indexOf(locomotion), 0);
}

export function decodeLocomotion(code: number): AvatarLocomotion {
  const safe = Math.max(0, Math.min(LOCOMOTION_ORDER.length - 1, Math.round(code)));
  return LOCOMOTION_ORDER[safe] ?? 'idle';
}

export function supportsSharedSimMemory(): boolean {
  return (
    globalThis.crossOriginIsolated === true && typeof globalThis.SharedArrayBuffer === 'function'
  );
}

export interface SharedSimChannel {
  readonly buffer: ArrayBufferLike;
  readonly isShared: boolean;
  readonly header: Int32Array;
  readonly local: Float32Array;
  readonly planes: readonly [Float32Array, Float32Array];
  readonly maxActors: number;
}

export function attachSharedSimChannel(
  buffer: ArrayBufferLike,
  isShared: boolean,
  maxActors: number,
): SharedSimChannel {
  const safeMax = Math.max(1, Math.floor(maxActors));
  const planeFloats = safeMax * SIM_ACTOR_STRIDE;
  const planeBytes = planeFloats * Float32Array.BYTES_PER_ELEMENT;
  return {
    buffer,
    isShared,
    header: new Int32Array(buffer, 0, SIM_HEADER_INTS),
    local: new Float32Array(buffer, LOCAL_OFFSET_BYTES, SIM_LOCAL_FLOATS),
    planes: [
      new Float32Array(buffer, PLANE_0_OFFSET_BYTES, planeFloats),
      new Float32Array(buffer, PLANE_0_OFFSET_BYTES + planeBytes, planeFloats),
    ],
    maxActors: safeMax,
  };
}

export function createSharedSimChannel(
  maxActors: number = SIM_DEFAULT_MAX_ACTORS,
  forceNonShared = false,
): SharedSimChannel {
  const safeMax = Math.max(1, Math.floor(maxActors));
  const planeBytes = safeMax * SIM_ACTOR_STRIDE * Float32Array.BYTES_PER_ELEMENT;
  const totalBytes = PLANE_0_OFFSET_BYTES + planeBytes * 2;
  const useShared = !forceNonShared && supportsSharedSimMemory();
  const buffer: ArrayBufferLike = useShared
    ? new SharedArrayBuffer(totalBytes)
    : new ArrayBuffer(totalBytes);
  return attachSharedSimChannel(buffer, useShared, safeMax);
}

function loadInt(channel: SharedSimChannel, index: number): number {
  return channel.isShared ? Atomics.load(channel.header, index) : (channel.header[index] ?? 0);
}

function storeInt(channel: SharedSimChannel, index: number, value: number): void {
  if (channel.isShared) {
    Atomics.store(channel.header, index, value);
    return;
  }
  channel.header[index] = value;
}

export function writeSimLocalFocus(
  channel: SharedSimChannel,
  x: number,
  y: number,
  z: number,
  nowMs: number,
): void {
  const seq = loadInt(channel, HEADER_IDX_LOCAL_SEQ);
  channel.local[0] = x;
  channel.local[1] = y;
  channel.local[2] = z;
  channel.local[3] = nowMs;
  storeInt(channel, HEADER_IDX_LOCAL_SEQ, Math.trunc(seq + 1));
}

export interface MutableSimFocus {
  x: number;
  y: number;
  z: number;
  nowMs: number;
}

export function readSimLocalFocus(channel: SharedSimChannel, out: MutableSimFocus): number {
  const seq = loadInt(channel, HEADER_IDX_LOCAL_SEQ);
  out.x = channel.local[0] ?? 0;
  out.y = channel.local[1] ?? 0;
  out.z = channel.local[2] ?? 0;
  out.nowMs = channel.local[3] ?? 0;
  return seq;
}

export interface SimActorSnapshot {
  slotId: number;
  x: number;
  y: number;
  z: number;
  yawRad: number;
  locomotion: AvatarLocomotion;
  flags: number;
}

export interface SimActorWriteView {
  write: (index: number, actor: SimActorSnapshot) => void;
}

export function publishSimActors(
  channel: SharedSimChannel,
  count: number,
  fill: (writer: SimActorWriteView) => void,
  tickMs: number,
): number {
  const safeCount = Math.max(0, Math.min(channel.maxActors, Math.floor(count)));
  const current = loadInt(channel, HEADER_IDX_ACTIVE_PLANE) & 1;
  const next = current ^ 1;
  const plane = next === 0 ? channel.planes[0] : channel.planes[1];
  const writer: SimActorWriteView = {
    write: (index, actor) => {
      if (index < 0 || index >= safeCount) return;
      const base = index * SIM_ACTOR_STRIDE;
      plane[base] = actor.slotId;
      plane[base + 1] = actor.x;
      plane[base + 2] = actor.y;
      plane[base + 3] = actor.z;
      plane[base + 4] = actor.yawRad;
      plane[base + 5] = encodeLocomotion(actor.locomotion);
      plane[base + 6] = actor.flags;
      plane[base + 7] = tickMs;
    },
  };
  fill(writer);
  storeInt(channel, next === 0 ? HEADER_IDX_COUNT_PLANE_0 : HEADER_IDX_COUNT_PLANE_1, safeCount);
  storeInt(channel, HEADER_IDX_TICK_MS_INT, Math.floor(tickMs));
  storeInt(channel, HEADER_IDX_ACTIVE_PLANE, next);
  if (channel.isShared) {
    return Math.trunc(Atomics.add(channel.header, HEADER_IDX_GENERATION, 1) + 1);
  }
  const gen = Math.trunc((channel.header[HEADER_IDX_GENERATION] ?? 0) + 1);
  channel.header[HEADER_IDX_GENERATION] = gen;
  return gen;
}

export function readSimActors(
  channel: SharedSimChannel,
  visit: (actor: SimActorSnapshot) => void,
): number {
  const active = loadInt(channel, HEADER_IDX_ACTIVE_PLANE) & 1;
  const count = Math.min(
    channel.maxActors,
    Math.max(
      0,
      loadInt(channel, active === 0 ? HEADER_IDX_COUNT_PLANE_0 : HEADER_IDX_COUNT_PLANE_1),
    ),
  );
  const plane = active === 0 ? channel.planes[0] : channel.planes[1];
  const scratch: SimActorSnapshot = {
    slotId: 0,
    x: 0,
    y: 0,
    z: 0,
    yawRad: 0,
    locomotion: 'idle',
    flags: 0,
  };
  for (let i = 0; i < count; i += 1) {
    const base = i * SIM_ACTOR_STRIDE;
    scratch.slotId = plane[base] ?? 0;
    scratch.x = plane[base + 1] ?? 0;
    scratch.y = plane[base + 2] ?? 0;
    scratch.z = plane[base + 3] ?? 0;
    scratch.yawRad = plane[base + 4] ?? 0;
    scratch.locomotion = decodeLocomotion(plane[base + 5] ?? 0);
    scratch.flags = plane[base + 6] ?? 0;
    visit(scratch);
  }
  return count;
}

export function readSimGeneration(channel: SharedSimChannel): number {
  return loadInt(channel, HEADER_IDX_GENERATION);
}
