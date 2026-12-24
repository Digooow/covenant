import type {
  AuthoritativeAnchor,
  AvatarLocomotion,
  CharacterAppearance,
  WorldAvatarState,
  WorldMapId,
  WorldMapLayout,
  WorldMoveCorrection,
  WorldTeleported,
  WorldVector3,
} from '@covenant/shared';
import type { WorldSocketAccount } from './world-socket-session.resolver';

export interface WorldSyncConnection {
  readonly account: WorldSocketAccount;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  anchor: AuthoritativeAnchor;
  lastYawRad: number;
  lastLocomotion: AvatarLocomotion;
  appearance?: CharacterAppearance;
  appearanceVersion: number;
  lastAppearanceSyncMs: number;
  lastPersistMs: number;
  lastPositionSavedMs: number;
  rateWindowStartMs: number;
  movesInWindow: number;
}

export type WorldMoveOutcome =
  | { readonly kind: 'ignored' }
  | {
      readonly kind: 'broadcast';
      readonly state: WorldAvatarState;
      readonly correction: WorldMoveCorrection | null;
    };

export type WorldTeleportOutcome =
  | { readonly kind: 'ignored' }
  | {
      readonly kind: 'teleported';
      readonly state: WorldAvatarState;
      readonly arrival: WorldTeleported;
    };

export interface WorldConnectionPosition {
  readonly accountId: string;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  readonly position: WorldVector3;
}
