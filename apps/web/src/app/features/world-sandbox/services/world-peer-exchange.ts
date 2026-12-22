import {
  type CharacterAppearance,
  type WorldMapLayout,
  type WorldVector3,
  nearestImageInto,
  wrapPositionInto,
} from '@covenant/shared';
import type {
  LocalAvatarFrame,
  RemoteAvatarView,
  WorldSyncPort,
} from '../../../core/engine-ports/world-sandbox.port';

interface MutableVector3 {
  x: number;
  y: number;
  z: number;
}

interface MutableLocalFrame {
  readonly position: MutableVector3;
  readonly velocity: MutableVector3;
  yawRad: number;
  locomotion: LocalAvatarFrame['locomotion'];
}

interface MutableRemoteSlot {
  accountId: string;
  username: string;
  readonly position: MutableVector3;
  yawRad: number;
  locomotion: RemoteAvatarView['locomotion'];
  appearance?: CharacterAppearance;
}

export interface PeerScratch {
  readonly local: MutableLocalFrame;
  readonly pool: MutableRemoteSlot[];
  readonly nearby: RemoteAvatarView[];
  readonly actors: WorldVector3[];
}

export function exchangeWithPeers(
  sync: WorldSyncPort,
  layout: WorldMapLayout,
  frame: LocalAvatarFrame,
  nowMs: number,
  publish: boolean,
  scratch: PeerScratch,
): readonly RemoteAvatarView[] {
  // MEL-34: em voo livre nada sai; o pouso vira um `world:teleport` autoritativo e os
  // limites anti-teleporte do servidor seguem intactos.
  if (publish) {
    wrapPositionInto(layout, frame.position, scratch.local.position);
    scratch.local.velocity.x = frame.velocity.x;
    scratch.local.velocity.y = frame.velocity.y;
    scratch.local.velocity.z = frame.velocity.z;
    scratch.local.yawRad = frame.yawRad;
    scratch.local.locomotion = frame.locomotion;
    sync.publishLocalFrame(scratch.local, nowMs);
  }
  const raw = sync.sampleRemoteAvatars(nowMs);
  scratch.nearby.length = 0;
  scratch.actors.length = 1;
  scratch.actors[0] = frame.position;
  for (let i = 0; i < raw.length; i += 1) {
    const view = raw[i];
    if (!view) continue;
    let slot = scratch.pool[i];
    if (!slot) {
      slot = {
        accountId: view.accountId,
        username: view.username,
        position: { x: 0, y: 0, z: 0 },
        yawRad: view.yawRad,
        locomotion: view.locomotion,
        appearance: view.appearance,
      };
      scratch.pool[i] = slot;
    } else {
      slot.accountId = view.accountId;
      slot.username = view.username;
      slot.yawRad = view.yawRad;
      slot.locomotion = view.locomotion;
      slot.appearance = view.appearance;
    }
    nearestImageInto(layout, frame.position, view.position, slot.position);
    scratch.nearby.push(slot);
    scratch.actors.push(slot.position);
  }
  return scratch.nearby;
}

export function createPeerScratch(): PeerScratch {
  return {
    local: {
      position: { x: 0, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'idle',
    },
    pool: [],
    nearby: [],
    actors: [],
  };
}
