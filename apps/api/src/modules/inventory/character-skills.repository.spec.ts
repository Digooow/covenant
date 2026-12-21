import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import {
  CHARACTER_SKILLS_READ_LIMIT,
  CharacterSkillsRepository,
} from './character-skills.repository';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

describe('CharacterSkillsRepository', () => {
  let prisma: DeepPrismaMock;
  let repository: CharacterSkillsRepository;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    repository = new CharacterSkillsRepository(prisma);
  });

  it('returns true only when the character belongs to the given account', async () => {
    prisma.character.findFirst.mockResolvedValue({ id: CHARACTER_ID } as never);
    await expect(
      repository.characterBelongsToAccount(CHARACTER_ID, ACCOUNT_ID),
    ).resolves.toBe(true);
    expect(prisma.character.findFirst).toHaveBeenCalledWith({
      where: { id: CHARACTER_ID, accountId: ACCOUNT_ID },
      select: { id: true },
    });

    prisma.character.findFirst.mockResolvedValue(null);
    await expect(
      repository.characterBelongsToAccount(CHARACTER_ID, 'other-account'),
    ).resolves.toBe(false);
  });

  it('loads skills sorted by skillId with the strict catalog read limit', async () => {
    const rows = [{ skillId: 'woodcutting', rank: 2, xp: 140 }];
    prisma.characterSkill.findMany.mockResolvedValue(rows as never);

    await expect(repository.findSkills(CHARACTER_ID)).resolves.toEqual(rows);
    expect(prisma.characterSkill.findMany).toHaveBeenCalledWith({
      where: { characterId: CHARACTER_ID },
      select: { skillId: true, rank: true, xp: true },
      orderBy: { skillId: 'asc' },
      take: CHARACTER_SKILLS_READ_LIMIT,
    });
  });
});
