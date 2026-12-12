import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  resolveTeleportLanding,
} from '@covenant/shared';
import { avatarStateOf, planTeleportAnchor } from './world-avatar-state';

const ACCOUNT = {
  accountId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
  username: 'viajante',
  role: 'ADMIN' as const,
};
const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('world avatar state helpers', () => {
  it('builds the broadcast state from the account and the pose', () => {
    const position = { x: 1, y: 2, z: 3 };
    expect(
      avatarStateOf(
        ACCOUNT,
        {
          mapId: layout.mapId,
          seq: 4,
          position,
          yawRad: 0.5,
          locomotion: 'run',
        },
        99,
      ),
    ).toEqual({
      accountId: ACCOUNT.accountId,
      username: ACCOUNT.username,
      mapId: layout.mapId,
      seq: 4,
      position,
      yawRad: 0.5,
      locomotion: 'run',
      serverTimeMs: 99,
    });
  });

  it('places the teleport anchor on the ground above every in-flight sequence', () => {
    const anchor = { seq: 10, position: { x: 0, y: 0, z: 0 }, serverTimeMs: 0 };
    const target = { x: 300, z: -120 };
    const request = { mapId: layout.mapId, seq: 3, target };
    expect(planTeleportAnchor(anchor, layout, request, 50)).toEqual({
      seq: 11,
      position: resolveTeleportLanding(layout, target),
      serverTimeMs: 50,
    });
    expect(
      planTeleportAnchor(anchor, layout, { ...request, seq: 2_147_483_647 }, 50)
        .seq,
    ).toBe(2_147_483_647);
  });
});
