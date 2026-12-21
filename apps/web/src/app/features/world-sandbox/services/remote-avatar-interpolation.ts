import {
  type AvatarLocomotion,
  WORLD_SYNC_LIMITS,
  type WorldAvatarState,
  type WorldVector3,
} from '@covenant/shared';
import { normalizeAngle, shortestAngleDelta } from './chibi-locomotion.model';

export interface RemoteAvatarSample {
  readonly receivedAtMs: number;
  readonly position: WorldVector3;
  readonly yawRad: number;
  readonly locomotion: AvatarLocomotion;
}

const MAX_BUFFERED_SAMPLES = 20;

export type PositionUnwrapper = (previous: WorldVector3, next: WorldVector3) => WorldVector3;

const keepPosition: PositionUnwrapper = (_previous, next) => next;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class RemoteAvatarBuffer {
  private readonly samples: RemoteAvatarSample[] = [];
  private readonly scratchSample = {
    receivedAtMs: 0,
    position: { x: 0, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'idle' as AvatarLocomotion,
  };
  private lastSeq = -1;

  constructor(
    private readonly delayMs: number = WORLD_SYNC_LIMITS.REMOTE_INTERPOLATION_DELAY_MS,
    private readonly unwrap: PositionUnwrapper = keepPosition,
  ) {}

  push(state: WorldAvatarState, receivedAtMs: number): boolean {
    if (state.seq <= this.lastSeq) {
      return false;
    }
    this.lastSeq = state.seq;
    const previous = this.samples.at(-1);
    const unwrapped = previous ? this.unwrap(previous.position, state.position) : state.position;
    if (previous && jumpedAway(previous.position, unwrapped)) this.samples.length = 0;
    this.samples.push({
      receivedAtMs,
      position: unwrapped,
      yawRad: state.yawRad,
      locomotion: state.locomotion,
    });
    if (this.samples.length > MAX_BUFFERED_SAMPLES) {
      this.samples.splice(0, this.samples.length - MAX_BUFFERED_SAMPLES);
    }
    return true;
  }

  sample(nowMs: number): RemoteAvatarSample | null {
    return this.sampleInternal(nowMs, false);
  }

  sampleInto(nowMs: number): RemoteAvatarSample | null {
    return this.sampleInternal(nowMs, true);
  }

  private sampleInternal(nowMs: number, reuseScratch: boolean): RemoteAvatarSample | null {
    const first = this.samples[0];
    if (!first) return null;
    const renderAt = nowMs - this.delayMs;
    if (renderAt <= first.receivedAtMs) return first;
    for (let i = this.samples.length - 1; i > 0; i -= 1) {
      const older = this.samples[i - 1];
      const newer = this.samples[i];
      if (older && newer && renderAt >= older.receivedAtMs) {
        if (renderAt >= newer.receivedAtMs) return newer;
        return interpolate(older, newer, renderAt, reuseScratch ? this.scratchSample : undefined);
      }
    }
    return this.samples.at(-1) ?? null;
  }
}

function jumpedAway(previous: WorldVector3, next: WorldVector3): boolean {
  return (
    Math.hypot(next.x - previous.x, next.z - previous.z) >
    WORLD_SYNC_LIMITS.TELEPORT_SNAP_DISTANCE_M
  );
}

function interpolate(
  older: RemoteAvatarSample,
  newer: RemoteAvatarSample,
  renderAt: number,
  out?: {
    receivedAtMs: number;
    position: { x: number; y: number; z: number };
    yawRad: number;
    locomotion: AvatarLocomotion;
  },
): RemoteAvatarSample {
  const span = Math.max(1, newer.receivedAtMs - older.receivedAtMs);
  const t = Math.min(1, Math.max(0, (renderAt - older.receivedAtMs) / span));
  const x = lerp(older.position.x, newer.position.x, t);
  const y = lerp(older.position.y, newer.position.y, t);
  const z = lerp(older.position.z, newer.position.z, t);
  const yawRad = normalizeAngle(older.yawRad + shortestAngleDelta(older.yawRad, newer.yawRad) * t);
  const locomotion = t < 0.5 ? older.locomotion : newer.locomotion;
  if (out) {
    out.receivedAtMs = renderAt;
    out.position.x = x;
    out.position.y = y;
    out.position.z = z;
    out.yawRad = yawRad;
    out.locomotion = locomotion;
    return out;
  }
  return { receivedAtMs: renderAt, position: { x, y, z }, yawRad, locomotion };
}
