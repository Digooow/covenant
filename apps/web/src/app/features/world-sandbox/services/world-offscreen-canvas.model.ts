import type { CharacterKitLook, HardwareTier, WorldMapId } from '@covenant/shared';
import { isAutomatedBrowser } from '../../../core/engine-ports/babylon-backend.util';

/**
 * Fundação de arquitetura para `OffscreenCanvas` Render Worker (`MEL-94`).
 * Ativação futura condicionada a `?renderWorker=1` e paridade completa de input/HUD.
 */
export interface OffscreenRenderEnv {
  readonly search?: string;
  readonly hasOffscreenCanvas?: boolean;
  readonly hasWorker?: boolean;
  readonly hasTransferControl?: boolean;
  readonly navigator?: { readonly webdriver?: boolean };
}

export function readRenderWorkerOptIn(search: string | undefined): boolean {
  const raw = new URLSearchParams(search ?? '').get('renderWorker')?.trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

export function canUseOffscreenRenderWorker(env: OffscreenRenderEnv = {}): boolean {
  if (!readRenderWorkerOptIn(env.search)) return false;
  if (isAutomatedBrowser(env.navigator ?? globalThis.navigator)) return false;
  const hasOffscreen = env.hasOffscreenCanvas ?? typeof OffscreenCanvas === 'function';
  const hasWorker = env.hasWorker ?? typeof Worker === 'function';
  const hasTransfer =
    env.hasTransferControl ??
    (typeof HTMLCanvasElement === 'function' &&
      'transferControlToOffscreen' in HTMLCanvasElement.prototype);
  return hasOffscreen && hasWorker && hasTransfer;
}

export interface BridgeInputState {
  readonly forward: number;
  readonly right: number;
  readonly jump: boolean;
  readonly sprint: boolean;
  readonly superSprint: boolean;
  readonly dash: boolean;
  readonly flying: boolean;
  readonly noclip: boolean;
  readonly vertical: number;
}

const BIT_FORWARD_POS = 1 << 0;
const BIT_FORWARD_NEG = 1 << 1;
const BIT_RIGHT_POS = 1 << 2;
const BIT_RIGHT_NEG = 1 << 3;
const BIT_JUMP = 1 << 4;
const BIT_SPRINT = 1 << 5;
const BIT_SUPER_SPRINT = 1 << 6;
const BIT_DASH = 1 << 7;
const BIT_FLYING = 1 << 8;
const BIT_NOCLIP = 1 << 9;
const BIT_VERTICAL_POS = 1 << 10;
const BIT_VERTICAL_NEG = 1 << 11;

export function encodeWorldInputBits(input: BridgeInputState): number {
  let bits = 0;
  if (input.forward > 0) bits |= BIT_FORWARD_POS;
  else if (input.forward < 0) bits |= BIT_FORWARD_NEG;
  if (input.right > 0) bits |= BIT_RIGHT_POS;
  else if (input.right < 0) bits |= BIT_RIGHT_NEG;
  if (input.jump) bits |= BIT_JUMP;
  if (input.sprint) bits |= BIT_SPRINT;
  if (input.superSprint) bits |= BIT_SUPER_SPRINT;
  if (input.dash) bits |= BIT_DASH;
  if (input.flying) bits |= BIT_FLYING;
  if (input.noclip) bits |= BIT_NOCLIP;
  if (input.vertical > 0) bits |= BIT_VERTICAL_POS;
  else if (input.vertical < 0) bits |= BIT_VERTICAL_NEG;
  return bits;
}

function decodeSignedAxis(bits: number, posMask: number, negMask: number): number {
  if ((bits & posMask) !== 0) return 1;
  if ((bits & negMask) !== 0) return -1;
  return 0;
}

export function decodeWorldInputBits(bits: number): BridgeInputState {
  return {
    forward: decodeSignedAxis(bits, BIT_FORWARD_POS, BIT_FORWARD_NEG),
    right: decodeSignedAxis(bits, BIT_RIGHT_POS, BIT_RIGHT_NEG),
    jump: (bits & BIT_JUMP) !== 0,
    sprint: (bits & BIT_SPRINT) !== 0,
    superSprint: (bits & BIT_SUPER_SPRINT) !== 0,
    dash: (bits & BIT_DASH) !== 0,
    flying: (bits & BIT_FLYING) !== 0,
    noclip: (bits & BIT_NOCLIP) !== 0,
    vertical: decodeSignedAxis(bits, BIT_VERTICAL_POS, BIT_VERTICAL_NEG),
  };
}

export const BRIDGE_INPUT_INTS = 4;

export function writeBridgeInputBuffer(
  view: Int32Array,
  bits: number,
  seq: number,
  isShared: boolean,
): void {
  if (isShared) {
    Atomics.store(view, 0, bits);
    Atomics.store(view, 1, seq);
    return;
  }
  view[0] = bits;
  view[1] = seq;
}

export function readBridgeInputBuffer(
  view: Int32Array,
  isShared: boolean,
): { readonly bits: number; readonly seq: number } {
  if (isShared) {
    return { bits: Atomics.load(view, 0), seq: Atomics.load(view, 1) };
  }
  return { bits: view[0] ?? 0, seq: view[1] ?? 0 };
}

export type WorldRenderBridgeCommand =
  | {
      readonly kind: 'init';
      readonly canvas: OffscreenCanvas;
      readonly mapId: WorldMapId;
      readonly tier: HardwareTier;
      readonly width: number;
      readonly height: number;
      readonly dpr: number;
      readonly inputBuffer: ArrayBufferLike;
      readonly isSharedInput: boolean;
    }
  | {
      readonly kind: 'resize';
      readonly width: number;
      readonly height: number;
      readonly dpr: number;
    }
  | { readonly kind: 'look'; readonly look: CharacterKitLook }
  | { readonly kind: 'suspend'; readonly suspended: boolean }
  | { readonly kind: 'dispose' };

export type WorldRenderBridgeEvent =
  | { readonly kind: 'ready' }
  | { readonly kind: 'frame'; readonly fps: number; readonly frameMs: number }
  | { readonly kind: 'contextLost' }
  | { readonly kind: 'error'; readonly message: string };
