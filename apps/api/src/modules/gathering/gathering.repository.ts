import {
  type CharacterAttributes,
  type InventoryEntry,
  type applySkillTrainingAction,
} from '@covenant/shared';
import type { PrismaService } from '../../infra/prisma.service';
import { CHARACTER_ATTRIBUTES_SELECT } from '../characters/character.repository';
import { INVENTORY_READ_LIMIT } from '../inventory/inventory.repository';

const DEFAULT_ATTR = 5;
const NO_ATTRS: CharacterAttributes = {
  physique: DEFAULT_ATTR,
  dexterity: DEFAULT_ATTR,
  stamina: DEFAULT_ATTR,
  magic: DEFAULT_ATTR,
  perception: DEFAULT_ATTR,
  willpower: DEFAULT_ATTR,
  handling: DEFAULT_ATTR,
};

const BACKPACK_WHERE = {
  container: 'BACKPACK',
  slotIndex: { not: null },
} as const;
const ITEM_SELECT = {
  itemKey: true,
  quantity: true,
  quality: true,
  durability: true,
  slotIndex: true,
  creatorCharacterId: true,
} as const;

export interface GatherCharacterContext {
  readonly inventoryVersion: number;
  readonly staminaCurrent: number;
  readonly attributes: CharacterAttributes;
  readonly skills: ReadonlyArray<{
    readonly skillId: string;
    readonly rank: number;
    readonly xp: number;
  }>;
  readonly entries: readonly InventoryEntry[];
}

export async function loadGatherCharacter(
  prisma: PrismaService,
  accountId: string,
  characterId: string,
): Promise<GatherCharacterContext | null> {
  const row = await prisma.character.findFirst({
    where: { id: characterId, accountId },
    select: {
      inventoryVersion: true,
      staminaCurrent: true,
      attributes: { select: CHARACTER_ATTRIBUTES_SELECT },
      skills: { select: { skillId: true, rank: true, xp: true } },
      inventoryItems: {
        where: BACKPACK_WHERE,
        select: ITEM_SELECT,
        orderBy: { slotIndex: 'asc' },
        take: INVENTORY_READ_LIMIT,
      },
    },
  });
  if (!row) return null;
  const entries = row.inventoryItems.map((item) => ({
    ...item,
    slotIndex: item.slotIndex ?? 0,
  }));
  return {
    inventoryVersion: row.inventoryVersion,
    staminaCurrent: row.staminaCurrent,
    attributes: row.attributes ?? NO_ATTRS,
    skills: row.skills,
    entries,
  };
}

export interface CommitGatherInput {
  readonly characterId: string;
  readonly expectedVersion: number;
  readonly nextStamina: number;
  readonly entries: readonly InventoryEntry[];
  readonly training: ReturnType<typeof applySkillTrainingAction>;
}

export async function commitGatherOutcome(
  prisma: PrismaService,
  input: CommitGatherInput,
): Promise<number | null> {
  const { characterId, expectedVersion, nextStamina, entries, training } =
    input;
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.character.updateMany({
      where: { id: characterId, inventoryVersion: expectedVersion },
      data: {
        inventoryVersion: { increment: 1 },
        staminaCurrent: nextStamina,
      },
    });
    if (claimed.count !== 1) return null;
    await tx.inventoryItem.deleteMany({
      where: { characterId, ...BACKPACK_WHERE, equippedSlot: null },
    });
    if (entries.length > 0) {
      await tx.inventoryItem.createMany({
        data: entries.map((entry) => ({
          characterId,
          ...entry,
          creatorCharacterId: entry.creatorCharacterId ?? null,
        })),
      });
    }
    const ids = training.skillGains.map((gain) => gain.skillId);
    if (ids.length > 0) {
      const ranks = ids.map((id) => training.nextState.skills[id]?.rank ?? 0);
      const xps = ids.map((id) => training.nextState.skills[id]?.xp ?? 0);
      await tx.$executeRaw`INSERT INTO "CharacterSkill" ("characterId", "skillId", "rank", "xp", "updatedAt") SELECT ${characterId}::uuid, s.skill_id, s.rank, s.xp, now() FROM unnest(${ids}::text[], ${ranks}::smallint[], ${xps}::int[]) AS s(skill_id, rank, xp) ON CONFLICT ("characterId", "skillId") DO UPDATE SET "rank" = EXCLUDED."rank", "xp" = EXCLUDED."xp", "updatedAt" = now()`;
    }
    return expectedVersion + 1;
  });
}
