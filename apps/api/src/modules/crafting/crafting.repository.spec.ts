import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import { INVENTORY_READ_LIMIT } from '../inventory/inventory.repository';
import { CraftingRepository } from './crafting.repository';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function mockInteractiveTransaction(prisma: DeepPrismaMock): void {
  const txFn = prisma.$transaction as unknown as jest.Mock;
  txFn.mockImplementation(
    (callback: (tx: DeepPrismaMock) => Promise<unknown>) => callback(prisma),
  );
}

const ENTRY = {
  itemKey: 'pedra',
  quantity: 3,
  quality: 30,
  durability: null,
  slotIndex: 0,
  creatorCharacterId: null,
};

describe('CraftingRepository', () => {
  let prisma: DeepPrismaMock;
  let repository: CraftingRepository;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    repository = new CraftingRepository(prisma);
  });

  it('lê versão, posto da skill e só os itens soltos da mochila da conta dona', async () => {
    prisma.character.findFirst.mockResolvedValue({
      inventoryVersion: 4,
      skills: [{ rank: 7 }],
      inventoryItems: [ENTRY],
    } as never);
    await expect(
      repository.loadCraftContext(CHARACTER_ID, ACCOUNT_ID, 'smithing'),
    ).resolves.toEqual({ inventoryVersion: 4, skillRank: 7, entries: [ENTRY] });
    const args = prisma.character.findFirst.mock.calls[0]?.[0] as {
      where: unknown;
      select: { inventoryItems: { where: unknown; take: number } };
    };
    expect(args.where).toEqual({ id: CHARACTER_ID, accountId: ACCOUNT_ID });
    expect(args.select.inventoryItems.where).toEqual({
      container: 'BACKPACK',
      slotIndex: { not: null },
      equippedSlot: null,
    });
    expect(args.select.inventoryItems.take).toBe(INVENTORY_READ_LIMIT);
  });

  it('devolve null quando o personagem não é da conta', async () => {
    prisma.character.findFirst.mockResolvedValue(null);
    await expect(
      repository.loadCraftContext(CHARACTER_ID, ACCOUNT_ID, 'smithing'),
    ).resolves.toBeNull();
  });

  it('volta conflito sem tocar na mochila quando a versão mudou', async () => {
    mockInteractiveTransaction(prisma);
    prisma.character.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repository.commitCraft({
        characterId: CHARACTER_ID,
        expectedVersion: 2,
        entries: [ENTRY],
        skillShares: [{ skillId: 'smithing', xp: 10 }],
      }),
    ).resolves.toEqual({ status: 'conflict' });
    expect(prisma.inventoryItem.deleteMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('troca a mochila e soma o XP sobre o que já estava gravado', async () => {
    mockInteractiveTransaction(prisma);
    prisma.character.updateMany.mockResolvedValue({ count: 1 });
    prisma.inventoryItem.deleteMany.mockResolvedValue({ count: 2 });
    prisma.inventoryItem.createMany.mockResolvedValue({ count: 1 });
    prisma.characterSkill.findMany.mockResolvedValue([
      { skillId: 'smithing', rank: 0, xp: 30 },
    ] as never);
    (prisma.$executeRaw as unknown as jest.Mock).mockResolvedValue(2);
    const result = await repository.commitCraft({
      characterId: CHARACTER_ID,
      expectedVersion: 2,
      entries: [ENTRY],
      skillShares: [
        { skillId: 'smithing', xp: 15 },
        { skillId: 'crafting', xp: 10 },
      ],
    });
    expect(result).toEqual({
      status: 'ok',
      inventoryVersion: 3,
      skillGains: [
        { skillId: 'smithing', rank: 1, xp: 5, ranksGained: 1 },
        { skillId: 'crafting', rank: 0, xp: 10, ranksGained: 0 },
      ],
    });
    expect(prisma.character.updateMany).toHaveBeenCalledWith({
      where: { id: CHARACTER_ID, inventoryVersion: 2 },
      data: { inventoryVersion: { increment: 1 } },
    });
    expect(prisma.inventoryItem.createMany).toHaveBeenCalledWith({
      data: [{ characterId: CHARACTER_ID, ...ENTRY }],
    });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('não grava nada novo quando a mochila fica vazia e não há XP', async () => {
    mockInteractiveTransaction(prisma);
    prisma.character.updateMany.mockResolvedValue({ count: 1 });
    prisma.inventoryItem.deleteMany.mockResolvedValue({ count: 1 });
    await repository.commitCraft({
      characterId: CHARACTER_ID,
      expectedVersion: 0,
      entries: [],
      skillShares: [],
    });
    expect(prisma.inventoryItem.createMany).not.toHaveBeenCalled();
    expect(prisma.characterSkill.findMany).not.toHaveBeenCalled();
  });
});
