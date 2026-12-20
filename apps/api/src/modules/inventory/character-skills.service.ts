import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CHARACTER_SKILL_NODES,
  type CharacterSkillsResponse,
  CharacterSkillsResponseSchema,
  xpRequiredForSkillRank,
} from '@covenant/shared';
import { CharacterSkillsRepository } from './character-skills.repository';

const TRAINABLE_SKILL_IDS = CHARACTER_SKILL_NODES.filter(
  (node) => node.trainable,
).map((node) => node.id);

@Injectable()
export class CharacterSkillsService {
  constructor(private readonly skillsRepository: CharacterSkillsRepository) {}

  /** Todas as skills treináveis, com posto 0 para as que ainda não têm linha salva. */
  async getSkills(
    accountId: string,
    characterId: string,
  ): Promise<CharacterSkillsResponse> {
    const owned = await this.skillsRepository.characterBelongsToAccount(
      characterId,
      accountId,
    );
    if (!owned) {
      throw new NotFoundException('Personagem não encontrado para esta conta.');
    }
    const rows = await this.skillsRepository.findSkills(characterId);
    const saved = new Map(rows.map((row) => [row.skillId, row]));
    return CharacterSkillsResponseSchema.parse({
      characterId,
      skills: TRAINABLE_SKILL_IDS.map((skillId) => {
        const row = saved.get(skillId);
        const rank = row?.rank ?? 0;
        return {
          skillId,
          rank,
          xp: row?.xp ?? 0,
          xpToNext: xpRequiredForSkillRank(rank),
        };
      }),
    });
  }
}
