import { Injectable } from '@nestjs/common';
import type { CharacterAttributes, InventoryEntry } from '@covenant/shared';
import { PrismaService } from '../../infra/prisma.service';
import { CHARACTER_ATTRIBUTES_SELECT } from '../characters/character.repository';

export const INVENTORY_ITEM_SELECT = {
  id: true,
  itemKey: true,
  quantity: true,
  quality: true,
  durability: true,
  slotIndex: true,
  equippedSlot: true,
} as const;

export interface PersistedInventoryItem {
  readonly id: string;
  readonly itemKey: string;
  readonly quantity: number;
  readonly quality: number;
  readonly durability: number | null;
  readonly slotIndex: number | null;
  readonly equippedSlot: string | null;
}

export interface CharacterInventoryOwner {
  readonly id: string;
  readonly originKey: string;
  readonly level: number;
  readonly inventoryVersion: number;
  readonly starterKitGrantedAt: Date | null;
  readonly attributes: CharacterAttributes | null;
}

/** Limite de leitura: mochila (40) + equipamento (8) com folga; o baú da praça tem rota própria. */
export const INVENTORY_READ_LIMIT = 64;

@Injectable()
export class InventoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  findOwnedCharacter(
    characterId: string,
    accountId: string,
  ): Promise<CharacterInventoryOwner | null> {
    return this.prisma.character.findFirst({
      where: { id: characterId, accountId },
      select: {
        id: true,
        originKey: true,
        level: true,
        inventoryVersion: true,
        starterKitGrantedAt: true,
        attributes: { select: CHARACTER_ATTRIBUTES_SELECT },
      },
    });
  }

  findBackpackItems(characterId: string): Promise<PersistedInventoryItem[]> {
    return this.prisma.inventoryItem.findMany({
      where: { characterId, container: 'BACKPACK' },
      select: INVENTORY_ITEM_SELECT,
      orderBy: [{ slotIndex: 'asc' }, { createdAt: 'asc' }],
      take: INVENTORY_READ_LIMIT,
    });
  }

  /**
   * Dá o kit inicial uma única vez. A marca `starterKitGrantedAt` só é gravada
   * por quem a encontrar vazia, então duas leituras ao mesmo tempo não duplicam itens.
   */
  grantStarterKitOnce(
    characterId: string,
    entries: readonly InventoryEntry[],
  ): Promise<{ readonly granted: boolean; readonly version: number }> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.character.updateMany({
        where: { id: characterId, starterKitGrantedAt: null },
        data: {
          starterKitGrantedAt: new Date(),
          inventoryVersion: { increment: 1 },
        },
      });
      if (claimed.count === 1 && entries.length > 0) {
        await tx.inventoryItem.createMany({
          data: entries.map((entry) => ({
            characterId,
            itemKey: entry.itemKey,
            quantity: entry.quantity,
            quality: entry.quality,
            durability: entry.durability,
            slotIndex: entry.slotIndex,
          })),
        });
      }
      const current = await tx.character.findUnique({
        where: { id: characterId },
        select: { inventoryVersion: true },
      });
      return {
        granted: claimed.count === 1,
        version: current?.inventoryVersion ?? 0,
      };
    });
  }
}
