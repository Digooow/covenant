import { Injectable } from '@nestjs/common';
import { CHARACTER_SKILL_NODES } from '@covenant/shared';
import { PrismaService } from '../../infra/prisma.service';

export interface PersistedCharacterSkill {
  readonly skillId: string;
  readonly rank: number;
  readonly xp: number;
}

/** Uma linha por skill no máximo; o catálogo inteiro cabe com folga. */
export const CHARACTER_SKILLS_READ_LIMIT = CHARACTER_SKILL_NODES.length + 8;

@Injectable()
export class CharacterSkillsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async characterBelongsToAccount(
    characterId: string,
    accountId: string,
  ): Promise<boolean> {
    const found = await this.prisma.character.findFirst({
      where: { id: characterId, accountId },
      select: { id: true },
    });
    return found !== null;
  }

  findSkills(characterId: string): Promise<PersistedCharacterSkill[]> {
    return this.prisma.characterSkill.findMany({
      where: { characterId },
      select: { skillId: true, rank: true, xp: true },
      orderBy: { skillId: 'asc' },
      take: CHARACTER_SKILLS_READ_LIMIT,
    });
  }
}
