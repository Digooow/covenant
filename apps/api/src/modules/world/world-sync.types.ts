import type {
  AuthoritativeAnchor,
  WorldAvatarState,
  WorldMapId,
  WorldMapLayout,
  WorldMoveCorrection,
  WorldTeleported,
} from '@covenant/shared';
import type { WorldSocketAccount } from './world-socket-session.resolver';

export interface WorldSyncConnection {
  readonly account: WorldSocketAccount;
  readonly mapId: WorldMapId;
  readonly layout: WorldMapLayout;
  anchor: AuthoritativeAnchor;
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
