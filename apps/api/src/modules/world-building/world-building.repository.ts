import { Injectable } from '@nestjs/common';
import type { MaterialCost } from '@covenant/shared';
import { PrismaService } from '../../infra/prisma.service';
import { INVENTORY_READ_LIMIT } from '../inventory/inventory.repository';

const LOOSE_BACKPACK_WHERE = {
  container: 'BACKPACK',
  slotIndex: { not: null },
  equippedSlot: null,
} as const;

const ITEM_SELECT = {
  id: true,
  itemKey: true,
  quantity: true,
  slotIndex: true,
} as const;

export interface BuildingInventoryItemRow {
  readonly id: string;
  readonly itemKey: string;
  readonly quantity: number;
  readonly slotIndex: number | null;
}

export interface BuildingInventoryContext {
  readonly characterId: string;
  readonly inventoryVersion: number;
  readonly items: readonly BuildingInventoryItemRow[];
  readonly totals: Readonly<Record<string, number>>;
}

export interface PlannedMaterialDeduction {
  readonly updates: ReadonlyArray<{
    readonly id: string;
    readonly nextQuantity: number;
  }>;
  readonly deleteIds: readonly string[];
}

export type MaterialDeductionPlanResult =
  | { readonly status: 'insufficient' }
  | { readonly status: 'ok'; readonly plan: PlannedMaterialDeduction };

export interface DeductMaterialsInput {
  readonly characterId: string;
  readonly expectedVersion: number;
  readonly items: readonly BuildingInventoryItemRow[];
  readonly costs: readonly MaterialCost[];
}

export type DeductMaterialsResult =
  | { readonly status: 'ok'; readonly inventoryVersion: number }
  | { readonly status: 'insufficient' }
  | { readonly status: 'conflict' };

function sumMaterialTotals(
  items: readonly BuildingInventoryItemRow[],
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const item of items) {
    totals[item.itemKey] = (totals[item.itemKey] ?? 0) + item.quantity;
  }
  return totals;
}

function consumeCostFromKey(
  rows: readonly BuildingInventoryItemRow[],
  neededQty: number,
  updates: Array<{ id: string; nextQuantity: number }>,
  deleteIds: string[],
): boolean {
  let remaining = Math.max(0, Math.trunc(neededQty));
  for (const row of rows) {
    if (remaining <= 0) break;
    const take = Math.min(row.quantity, remaining);
    const nextQty = row.quantity - take;
    remaining -= take;
    if (nextQty <= 0) {
      deleteIds.push(row.id);
    } else {
      updates.push({ id: row.id, nextQuantity: nextQty });
    }
  }
  return remaining === 0;
}

/**
 * Planeja deduções determinísticas (ordenadas por `id`) sem efeitos colaterais,
 * evitando deadlocks entre transações concorrentes.
 */
export function planMaterialDeduction(
  items: readonly BuildingInventoryItemRow[],
  costs: readonly MaterialCost[],
): MaterialDeductionPlanResult {
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  const grouped = new Map<string, BuildingInventoryItemRow[]>();
  for (const row of sorted) {
    const bucket = grouped.get(row.itemKey);
    if (bucket) {
      bucket.push(row);
    } else {
      grouped.set(row.itemKey, [row]);
    }
  }
  const updates: Array<{ id: string; nextQuantity: number }> = [];
  const deleteIds: string[] = [];
  for (const cost of costs) {
    if (cost.qty <= 0) continue;
    const rows = grouped.get(cost.itemId) ?? [];
    if (!consumeCostFromKey(rows, cost.qty, updates, deleteIds)) {
      return { status: 'insufficient' };
    }
  }
  return { status: 'ok', plan: { updates, deleteIds } };
}

/**
 * Repositório isolado (projeção estrita) para leitura e dedução atômica de
 * materiais da mochila via controle otimista em `inventoryVersion`.
 */
@Injectable()
export class WorldBuildingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async loadInventoryContext(
    accountId: string,
    characterId?: string,
  ): Promise<BuildingInventoryContext | null> {
    const row = await this.prisma.character.findFirst({
      where: characterId ? { id: characterId, accountId } : { accountId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        inventoryVersion: true,
        inventoryItems: {
          where: LOOSE_BACKPACK_WHERE,
          select: ITEM_SELECT,
          orderBy: [{ slotIndex: 'asc' }, { id: 'asc' }],
          take: INVENTORY_READ_LIMIT,
        },
      },
    });
    if (!row) return null;
    return {
      characterId: row.id,
      inventoryVersion: row.inventoryVersion,
      items: row.inventoryItems,
      totals: sumMaterialTotals(row.inventoryItems),
    };
  }

  deductMaterials(input: DeductMaterialsInput): Promise<DeductMaterialsResult> {
    const planned = planMaterialDeduction(input.items, input.costs);
    if (planned.status !== 'ok')
      return Promise.resolve({ status: 'insufficient' });
    const { updates, deleteIds } = planned.plan;
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.character.updateMany({
        where: {
          id: input.characterId,
          inventoryVersion: input.expectedVersion,
        },
        data: { inventoryVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) return { status: 'conflict' };
      if (deleteIds.length > 0) {
        await tx.inventoryItem.deleteMany({
          where: {
            characterId: input.characterId,
            id: { in: [...deleteIds] },
          },
        });
      }
      if (updates.length > 0) {
        await Promise.all(
          updates.map((entry) =>
            tx.inventoryItem.update({
              where: { id: entry.id },
              data: { quantity: entry.nextQuantity },
            }),
          ),
        );
      }
      return { status: 'ok', inventoryVersion: input.expectedVersion + 1 };
    });
  }
}
