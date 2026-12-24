import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import {
  type InventoryEntry,
  type SkillXpShare,
  applySkillXp,
} from '@covenant/shared';
import { PrismaService } from '../../infra/prisma.service';
import { INVENTORY_READ_LIMIT } from '../inventory/inventory.repository';

export interface CraftContext {
  readonly inventoryVersion: number;
  readonly entries: readonly InventoryEntry[];
  readonly skillRank: number;
}

export interface CraftSkillGain {
  readonly skillId: string;
  readonly rank: number;
  readonly xp: number;
  readonly ranksGained: number;
}

export type CraftCommitResult =
  | { readonly status: 'conflict' }
  | {
      readonly status: 'ok';
      readonly inventoryVersion: number;
      readonly skillGains: readonly CraftSkillGain[];
    };

export interface CraftCommitInput {
  readonly characterId: string;
  readonly expectedVersion: number;
  readonly entries: readonly InventoryEntry[];
  readonly skillShares: readonly SkillXpShare[];
}

/** Só os itens soltos da mochila entram na criação; equipados ficam de fora. */
const LOOSE_BACKPACK_WHERE = {
  container: 'BACKPACK',
  slotIndex: { not: null },
  equippedSlot: null,
} as const;

@Injectable()
export class CraftingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async loadCraftContext(
    characterId: string,
    accountId: string,
    skillId: string,
  ): Promise<CraftContext | null> {
    const character = await this.prisma.character.findFirst({
      where: { id: characterId, accountId },
      select: {
        inventoryVersion: true,
        skills: {
          where: { skillId },
          select: { rank: true },
          take: 1,
        },
        inventoryItems: {
          where: LOOSE_BACKPACK_WHERE,
          select: {
            itemKey: true,
            quantity: true,
            quality: true,
            durability: true,
            slotIndex: true,
            creatorCharacterId: true,
          },
          orderBy: { slotIndex: 'asc' },
          take: INVENTORY_READ_LIMIT,
        },
      },
    });
    if (!character) return null;
    return {
      inventoryVersion: character.inventoryVersion,
      skillRank: character.skills[0]?.rank ?? 0,
      entries: character.inventoryItems.map((row) => ({
        itemKey: row.itemKey,
        quantity: row.quantity,
        quality: row.quality,
        durability: row.durability,
        slotIndex: row.slotIndex ?? 0,
        creatorCharacterId: row.creatorCharacterId,
      })),
    };
  }

  /**
   * Grava a mochila nova e o XP numa transação só. A versão do inventário
   * trava a linha do personagem: uma segunda criação paralela vê a versão
   * mudada e volta como conflito, sem duplicar itens.
   */
  commitCraft(input: CraftCommitInput): Promise<CraftCommitResult> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.character.updateMany({
        where: {
          id: input.characterId,
          inventoryVersion: input.expectedVersion,
        },
        data: { inventoryVersion: { increment: 1 } },
      });
      if (claimed.count !== 1) return { status: 'conflict' };
      await this.replaceLooseBackpack(tx, input);
      const skillGains = await this.applySkillShares(tx, input);
      return {
        status: 'ok',
        inventoryVersion: input.expectedVersion + 1,
        skillGains,
      };
    });
  }

  private async replaceLooseBackpack(
    tx: Prisma.TransactionClient,
    input: CraftCommitInput,
  ): Promise<void> {
    await tx.inventoryItem.deleteMany({
      where: { characterId: input.characterId, ...LOOSE_BACKPACK_WHERE },
    });
    if (input.entries.length === 0) return;
    await tx.inventoryItem.createMany({
      data: input.entries.map((entry) => ({
        characterId: input.characterId,
        itemKey: entry.itemKey,
        quantity: entry.quantity,
        quality: entry.quality,
        durability: entry.durability,
        slotIndex: entry.slotIndex,
        creatorCharacterId: entry.creatorCharacterId ?? null,
      })),
    });
  }

  private async applySkillShares(
    tx: Prisma.TransactionClient,
    input: CraftCommitInput,
  ): Promise<CraftSkillGain[]> {
    if (input.skillShares.length === 0) return [];
    const current = await tx.characterSkill.findMany({
      where: {
        characterId: input.characterId,
        skillId: { in: input.skillShares.map((share) => share.skillId) },
      },
      select: { skillId: true, rank: true, xp: true },
      take: input.skillShares.length,
    });
    const gains = input.skillShares.map((share) => {
      const row = current.find((entry) => entry.skillId === share.skillId);
      const next = applySkillXp(row ?? { rank: 0, xp: 0 }, share.xp);
      return { skillId: share.skillId, ...next };
    });
    await tx.$executeRaw`
      INSERT INTO "CharacterSkill" ("characterId", "skillId", "rank", "xp", "updatedAt")
      SELECT ${input.characterId}::uuid, s.skill_id, s.rank, s.xp, now()
      FROM unnest(
        ${gains.map((gain) => gain.skillId)}::text[],
        ${gains.map((gain) => gain.rank)}::smallint[],
        ${gains.map((gain) => gain.xp)}::int[]
      ) AS s(skill_id, rank, xp)
      ON CONFLICT ("characterId", "skillId")
      DO UPDATE SET "rank" = EXCLUDED."rank", "xp" = EXCLUDED."xp", "updatedAt" = now()
    `;
    return gains;
  }
}
