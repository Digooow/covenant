import { NotFoundException } from '@nestjs/common';
import {
  CHARACTER_SKILL_NODES,
  xpRequiredForSkillRank,
} from '@covenant/shared';
import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import {
  CHARACTER_SKILLS_READ_LIMIT,
  CharacterSkillsRepository,
} from './character-skills.repository';
import { CharacterSkillsService } from './character-skills.service';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('CharacterSkillsService', () => {
  let prisma: DeepPrismaMock;
  let service: CharacterSkillsService;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    service = new CharacterSkillsService(new CharacterSkillsRepository(prisma));
  });

  it('recusa personagem de outra conta', async () => {
    prisma.character.findFirst.mockResolvedValue(null);
    await expect(
      service.getSkills(ACCOUNT_ID, CHARACTER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.characterSkill.findMany).not.toHaveBeenCalled();
  });

  it('lista todas as skills treináveis, com o que já foi salvo', async () => {
    prisma.character.findFirst.mockResolvedValue({ id: CHARACTER_ID } as never);
    prisma.characterSkill.findMany.mockResolvedValue([
      { skillId: 'foraging', rank: 3, xp: 12 },
    ] as never);

    const result = await service.getSkills(ACCOUNT_ID, CHARACTER_ID);

    const trainable = CHARACTER_SKILL_NODES.filter((node) => node.trainable);
    expect(result.skills).toHaveLength(trainable.length);
    expect(result.skills.find((skill) => skill.skillId === 'foraging')).toEqual(
      {
        skillId: 'foraging',
        rank: 3,
        xp: 12,
        xpToNext: xpRequiredForSkillRank(3),
      },
    );
    expect(
      result.skills.find((skill) => skill.skillId === 'mining'),
    ).toMatchObject({
      rank: 0,
      xp: 0,
    });
    expect(prisma.characterSkill.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: CHARACTER_SKILLS_READ_LIMIT }),
    );
  });
});
