import type { PrismaService } from '../../infra/prisma.service';
import { WorldObjectsRepository } from './world-objects.repository';

const CHANGE = {
  objectId: '68:60:10:20',
  cutAtMs: 1_000,
  regrowAtMs: 121_000,
};

function createRepository() {
  const prisma = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    worldObjectChange: {
      findMany: jest.fn().mockResolvedValue([
        {
          objectId: CHANGE.objectId,
          cutAt: new Date(CHANGE.cutAtMs),
          regrowAt: new Date(CHANGE.regrowAtMs),
        },
      ]),
    },
  };
  return {
    prisma,
    repository: new WorldObjectsRepository(prisma as unknown as PrismaService),
  };
}

describe('WorldObjectsRepository', () => {
  it('diz se o corte ganhou ou se outro machado chegou antes', async () => {
    const { prisma, repository } = createRepository();
    const input = { mapId: 'atlas', regionId: 'bosque', change: CHANGE };
    await expect(repository.cut(input)).resolves.toBe(true);
    prisma.$executeRaw.mockResolvedValue(0);
    await expect(repository.cut(input)).resolves.toBe(false);
  });

  it('lista só o que ainda está cortado, a partir do último número lido', async () => {
    const { prisma, repository } = createRepository();
    const rows = await repository.listCut({
      mapId: 'atlas',
      regionId: 'bosque',
      after: '60:50:1:1',
      nowMs: 5_000,
      take: 51,
    });
    expect(rows).toEqual([CHANGE]);
    expect(prisma.worldObjectChange.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          mapId: 'atlas',
          regionId: 'bosque',
          regrowAt: { gt: new Date(5_000) },
          objectId: { gt: '60:50:1:1' },
        },
        take: 51,
      }),
    );
  });
});
