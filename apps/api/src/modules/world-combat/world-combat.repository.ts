import {
  type CharacterAttributes,
  type applySkillTrainingAction,
  computeCharacterDerivedVitals,
} from '@covenant/shared';
import type { PrismaService } from '../../infra/prisma.service';
import { CHARACTER_ATTRIBUTES_SELECT } from '../characters/character.repository';

const DEFAULT_ATTR = 5;
const FALLBACK_ATTRS: CharacterAttributes = {
  physique: DEFAULT_ATTR,
  dexterity: DEFAULT_ATTR,
  stamina: DEFAULT_ATTR,
  magic: DEFAULT_ATTR,
  perception: DEFAULT_ATTR,
  willpower: DEFAULT_ATTR,
  handling: DEFAULT_ATTR,
};

export interface CombatCharacterSnapshot {
  readonly characterId: string;
  readonly level: number;
  readonly hpCurrent: number;
  readonly hpMax: number;
  readonly staminaCurrent: number;
  readonly staminaMax: number;
  readonly attributes: CharacterAttributes;
  readonly skills: ReadonlyArray<{
    readonly skillId: string;
    readonly rank: number;
    readonly xp: number;
  }>;
}

const COMBAT_CHARACTER_SELECT = {
  id: true,
  level: true,
  hpCurrent: true,
  staminaCurrent: true,
  attributes: { select: CHARACTER_ATTRIBUTES_SELECT },
  skills: { select: { skillId: true, rank: true, xp: true } },
} as const;

export async function loadCombatCharacter(
  prisma: PrismaService,
  accountId: string,
  characterId?: string,
): Promise<CombatCharacterSnapshot | null> {
  const row = await prisma.character.findFirst({
    where: characterId ? { id: characterId, accountId } : { accountId },
    orderBy: { createdAt: 'desc' },
    select: COMBAT_CHARACTER_SELECT,
  });
  if (!row) return null;
  const attributes = row.attributes ?? FALLBACK_ATTRS;
  const derived = computeCharacterDerivedVitals(row.level, attributes);
  return {
    characterId: row.id,
    level: row.level,
    hpCurrent: Math.max(0, Math.min(derived.hpMax, row.hpCurrent)),
    hpMax: derived.hpMax,
    staminaCurrent: Math.max(
      0,
      Math.min(derived.staminaMax, row.staminaCurrent),
    ),
    staminaMax: derived.staminaMax,
    attributes,
    skills: row.skills,
  };
}

export interface PersistCombatOutcomeInput {
  readonly characterId: string;
  readonly hpCurrent: number;
  readonly staminaCurrent: number;
  readonly training?: ReturnType<typeof applySkillTrainingAction> | null;
}

export async function persistCombatOutcome(
  prisma: PrismaService,
  input: PersistCombatOutcomeInput,
): Promise<void> {
  const hpCurrent = Math.max(0, Math.round(input.hpCurrent));
  const staminaCurrent = Math.max(0, Math.round(input.staminaCurrent));
  const training = input.training ?? null;

  await prisma.$transaction(async (tx) => {
    const milestoneInc = training
      ? training.skillGains.reduce((sum, gain) => sum + gain.ranksGained, 0)
      : 0;
    await tx.character.update({
      where: { id: input.characterId },
      data: {
        hpCurrent,
        staminaCurrent,
        ...(milestoneInc > 0
          ? { totalSkillMilestones: { increment: milestoneInc } }
          : {}),
      },
      select: { id: true },
    });
    if (!training || training.skillGains.length === 0) return;
    const ids = training.skillGains.map((gain) => gain.skillId);
    const ranks = ids.map((id) => training.nextState.skills[id]?.rank ?? 0);
    const xps = ids.map((id) => training.nextState.skills[id]?.xp ?? 0);
    await tx.$executeRaw`INSERT INTO "CharacterSkill" ("characterId", "skillId", "rank", "xp", "updatedAt") SELECT ${input.characterId}::uuid, s.skill_id, s.rank, s.xp, now() FROM unnest(${ids}::text[], ${ranks}::smallint[], ${xps}::int[]) AS s(skill_id, rank, xp) ON CONFLICT ("characterId", "skillId") DO UPDATE SET "rank" = EXCLUDED."rank", "xp" = EXCLUDED."xp", "updatedAt" = now()`;
  });
}
