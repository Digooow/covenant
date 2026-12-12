import {
  type AuthoritativeAnchor,
  type WorldAvatarState,
  type WorldMapLayout,
  type WorldTeleportRequest,
  resolveTeleportLanding,
} from '@covenant/shared';
import type { WorldSocketAccount } from './world-socket-session.resolver';

const SEQUENCE_CEILING = 2_147_483_647;

export type WorldAvatarPose = Pick<
  WorldAvatarState,
  'mapId' | 'seq' | 'position' | 'yawRad' | 'locomotion'
>;

export function avatarStateOf(
  account: WorldSocketAccount,
  pose: WorldAvatarPose,
  nowMs: number,
): WorldAvatarState {
  return {
    accountId: account.accountId,
    username: account.username,
    mapId: pose.mapId,
    seq: pose.seq,
    position: pose.position,
    yawRad: pose.yawRad,
    locomotion: pose.locomotion,
    serverTimeMs: nowMs,
  };
}

export function planTeleportAnchor(
  anchor: AuthoritativeAnchor,
  layout: WorldMapLayout,
  request: WorldTeleportRequest,
  nowMs: number,
): AuthoritativeAnchor {
  return {
    seq: Math.min(SEQUENCE_CEILING, Math.max(anchor.seq, request.seq) + 1),
    position: resolveTeleportLanding(layout, request.target),
    serverTimeMs: nowMs,
  };
}
