import { Injectable } from '@nestjs/common';
import type { WorldObjectChange } from '@covenant/shared';
import { PrismaService } from '../../infra/prisma.service';

export interface CutObjectInput {
  readonly mapId: string;
  readonly regionId: string;
  readonly change: WorldObjectChange;
}

export interface ListChangesInput {
  readonly mapId: string;
  readonly regionId: string;
  readonly after?: string;
  readonly nowMs: number;
  readonly take: number;
}

@Injectable()
export class WorldObjectsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Corta numa instrução só: com dois machados ao mesmo tempo, um ganha e o outro recebe `false`.
   * A árvore que já voltou reusa a linha dela.
   */
  async cut({ mapId, regionId, change }: CutObjectInput): Promise<boolean> {
    const cutAt = new Date(change.cutAtMs);
    const regrowAt = new Date(change.regrowAtMs);
    const written = await this.prisma.$executeRaw`
      INSERT INTO "WorldObjectChange" ("mapId", "objectId", "regionId", "cutAt", "regrowAt")
      VALUES (${mapId}, ${change.objectId}, ${regionId}, ${cutAt}, ${regrowAt})
      ON CONFLICT ("mapId", "objectId") DO UPDATE
        SET "cutAt" = EXCLUDED."cutAt", "regrowAt" = EXCLUDED."regrowAt"
        WHERE "WorldObjectChange"."regrowAt" <= EXCLUDED."cutAt"`;
    return written === 1;
  }

  /** Só o que ainda está cortado, em ordem de número do objeto. */
  async listCut(input: ListChangesInput): Promise<WorldObjectChange[]> {
    const rows = await this.prisma.worldObjectChange.findMany({
      where: {
        mapId: input.mapId,
        regionId: input.regionId,
        regrowAt: { gt: new Date(input.nowMs) },
        ...(input.after ? { objectId: { gt: input.after } } : {}),
      },
      select: { objectId: true, cutAt: true, regrowAt: true },
      orderBy: { objectId: 'asc' },
      take: input.take,
    });
    return rows.map((row) => ({
      objectId: row.objectId,
      cutAtMs: row.cutAt.getTime(),
      regrowAtMs: row.regrowAt.getTime(),
    }));
  }
}
