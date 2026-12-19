import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { CharacterKitClip } from '@covenant/shared';
import {
  type ClipCadenceTable,
  type LocomotionCycleClip,
  isLocomotionCycleClip,
  phaseMatchedProgress,
} from './character-clip-cadence';

export type PlayClip = (
  clip: CharacterKitClip,
  reducedMotion: boolean,
  playbackScale?: number,
) => void;

/** Duração da mistura entre clipes, igual em qualquer taxa de quadros. */
const CLIP_BLEND_SECONDS = 0.2;
const MIN_BLEND_STEP = 0.02;
const FALLBACK_FRAME_MS = 1000 / 60;
/** Clipe usado quando o herói com animações próprias não tem o pedido (pulo, golpe...). */
const OWN_RIG_FALLBACK_CLIP: CharacterKitClip = 'idle';
const REDUCED_MOTION_SPEED = 0.6;
const CLIP_FALLBACKS: Readonly<Partial<Record<CharacterKitClip, readonly CharacterKitClip[]>>> = {
  sprint: ['run'],
  jump_start: ['jump'],
  roll: ['run'],
};

interface ResolvedClip {
  readonly name: CharacterKitClip;
  readonly group: AnimationGroup;
}

export interface ClipPlayerOptions {
  readonly clips: ReadonlyMap<string, AnimationGroup>;
  readonly allowOwnFallback: boolean;
  readonly cadence: ClipCadenceTable;
  /** Duração do último quadro em ms (motor do Babylon). */
  readonly frameMs: () => number;
}

function resolveClip(
  clips: ReadonlyMap<string, AnimationGroup>,
  clip: CharacterKitClip,
  allowOwnFallback: boolean,
): ResolvedClip | undefined {
  const candidates = [clip, ...(CLIP_FALLBACKS[clip] ?? [])];
  if (allowOwnFallback) candidates.push(OWN_RIG_FALLBACK_CLIP);
  for (const name of candidates) {
    const group = clips.get(name);
    if (group) return { name, group };
  }
  return undefined;
}

export function blendStepFor(frameMs: number): number {
  const ms = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : FALLBACK_FRAME_MS;
  return Math.min(1, Math.max(MIN_BLEND_STEP, ms / (CLIP_BLEND_SECONDS * 1000)));
}

function progressOf(group: AnimationGroup): number {
  const span = group.to - group.from;
  if (span <= 0) return 0;
  const progress = (group.getCurrentFrame() - group.from) / span;
  return progress - Math.floor(progress);
}

/** Toca um clipe por vez, com mistura por tempo e passada sincronizada entre andar e correr. */
export function createClipPlayer(options: ClipPlayerOptions): PlayClip {
  let active: ResolvedClip | null = null;
  return (clip, reducedMotion, playbackScale = 1) => {
    const next = resolveClip(options.clips, clip, options.allowOwnFallback);
    if (!next) return;
    next.group.speedRatio = (reducedMotion ? REDUCED_MOTION_SPEED : 1) * playbackScale;
    if (next.group === active?.group) return;
    const previous = active;
    const startProgress = matchedStart(previous, next.name, options.cadence);
    previous?.group.stop();
    next.group.blendingSpeed = blendStepFor(options.frameMs());
    next.group.start(true, next.group.speedRatio);
    if (startProgress > 0) {
      next.group.goToFrame(next.group.from + startProgress * (next.group.to - next.group.from));
    }
    active = next;
  };
}

function matchedStart(
  previous: ResolvedClip | null,
  nextName: CharacterKitClip,
  cadence: ClipCadenceTable,
): number {
  if (!previous || !isLocomotionCycleClip(previous.name) || !isLocomotionCycleClip(nextName)) {
    return 0;
  }
  const from: LocomotionCycleClip = previous.name;
  return phaseMatchedProgress(cadence[from], progressOf(previous.group), cadence[nextName]);
}
