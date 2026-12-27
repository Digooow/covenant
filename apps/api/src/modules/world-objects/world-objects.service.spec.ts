import {
  FIXED_REGION,
  type RegionObject,
  WORLD_OBJECT_CHANGES_PAGE_SIZE,
  WORLD_OBJECT_RULES,
  type WorldObjectChange,
  getWorldMapLayout,
} from '@covenant/shared';
import type { WorldSyncService } from '../world/world-sync.service';
import type { WorldObjectsRepository } from './world-objects.repository';
import { WorldObjectsService } from './world-objects.service';
import type { WorldRegionStore } from './world-region.store';

const NOW_MS = 1_700_000_000_000;
const TREE: RegionObject = {
  id: '68:60:100:200',
  kind: 'tree',
  x: 4_700,
  y: 30,
  z: 3_600,
  scale: 1,
  yawRad: 0,
  variant: 0,
};
const ROCK: RegionObject = { ...TREE, id: '68:60:300:400', kind: 'rock' };
const INTENT = { mapId: 'atlas' as const, objectId: TREE.id };

function createService(position: { x: number; z: number } | null = TREE) {
  const regions = {
    objects: jest.fn().mockResolvedValue({
      byId: (id: string) =>
        [TREE, ROCK].find((object) => object.id === id) ?? null,
    }),
  };
  const repository = {
    cut: jest.fn().mockResolvedValue(true),
    listCut: jest.fn().mockResolvedValue([]),
  };
  const worldSync = {
    positionOf: jest.fn(() =>
      position
        ? {
            accountId: 'conta',
            mapId: 'atlas',
            layout: getWorldMapLayout('atlas'),
            position: { x: position.x, y: 0, z: position.z },
          }
        : null,
    ),
  };
  const service = new WorldObjectsService(
    regions as unknown as WorldRegionStore,
    repository as unknown as WorldObjectsRepository,
    worldSync as unknown as WorldSyncService,
  );
  return { repository, service };
}

describe('WorldObjectsService', () => {
  it('corta a árvore ao alcance e diz quando ela volta', async () => {
    const { repository, service } = createService();
    const change = {
      objectId: TREE.id,
      cutAtMs: NOW_MS,
      regrowAtMs: NOW_MS + WORLD_OBJECT_RULES.REGROW_MS,
    };
    await expect(service.cut('c1', INTENT, NOW_MS)).resolves.toEqual({
      kind: 'ok',
      event: { mapId: 'atlas', change, serverNowMs: NOW_MS },
    });
    expect(repository.cut).toHaveBeenCalledWith({
      mapId: 'atlas',
      regionId: FIXED_REGION.id,
      change,
    });
  });

  it.each([
    ['not_in_world', null, TREE.id],
    ['unknown_object', TREE, '68:60:1:1'],
    ['not_cuttable', TREE, ROCK.id],
    [
      'too_far',
      { x: TREE.x + WORLD_OBJECT_RULES.CUT_REACH_M + 1, z: TREE.z },
      TREE.id,
    ],
  ])('recusa com %s sem gravar nada', async (code, position, objectId) => {
    const { repository, service } = createService(position);
    const result = await service.cut('c1', { ...INTENT, objectId }, NOW_MS);
    expect(result).toMatchObject({ kind: 'error', error: { code } });
    expect(repository.cut).not.toHaveBeenCalled();
  });

  it('recusa quando outro jogador cortou antes', async () => {
    const { repository, service } = createService();
    repository.cut.mockResolvedValue(false);
    await expect(service.cut('c1', INTENT, NOW_MS)).resolves.toMatchObject({
      kind: 'error',
      error: { code: 'already_cut' },
    });
  });

  it('pagina as mudanças e só aponta a próxima página quando há mais', async () => {
    const { repository, service } = createService();
    const rows: WorldObjectChange[] = Array.from(
      { length: WORLD_OBJECT_CHANGES_PAGE_SIZE + 1 },
      (_, index) => ({
        objectId: `68:60:1:${index}`,
        cutAtMs: NOW_MS,
        regrowAtMs: NOW_MS + 1,
      }),
    );
    repository.listCut.mockResolvedValueOnce(rows);
    const full = await service.changes(FIXED_REGION.id, undefined, NOW_MS);
    expect(full.changes).toHaveLength(WORLD_OBJECT_CHANGES_PAGE_SIZE);
    expect(full.nextAfter).toBe(full.changes.at(-1)?.objectId);
    const empty = await service.changes(FIXED_REGION.id, 'x', NOW_MS);
    expect(empty).toEqual({
      changes: [],
      nextAfter: null,
      serverNowMs: NOW_MS,
    });
  });
});
