import { buildStarterInventory } from '@covenant/shared';
import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import {
  INVENTORY_READ_LIMIT,
  InventoryRepository,
} from './inventory.repository';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function mockInteractiveTransaction(prisma: DeepPrismaMock): void {
  const txFn = prisma.$transaction as unknown as jest.Mock;
  txFn.mockImplementation(
    (callback: (tx: DeepPrismaMock) => Promise<unknown>) => callback(prisma),
  );
}

describe('InventoryRepository', () => {
  let prisma: DeepPrismaMock;
  let repository: InventoryRepository;

  beforeEach(() => {
    prisma = createDeepPrismaMock();
    repository = new InventoryRepository(prisma);
  });

  it('busca o personagem só da conta dona', async () => {
    prisma.character.findFirst.mockResolvedValue(null);
    await expect(
      repository.findOwnedCharacter(CHARACTER_ID, ACCOUNT_ID),
    ).resolves.toBeNull();
    expect(prisma.character.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: CHARACTER_ID, accountId: ACCOUNT_ID },
      }),
    );
  });

  it('lê a mochila com limite e ordem por espaço', async () => {
    prisma.inventoryItem.findMany.mockResolvedValue([]);
    await repository.findBackpackItems(CHARACTER_ID);
    expect(prisma.inventoryItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { characterId: CHARACTER_ID, container: 'BACKPACK' },
        take: INVENTORY_READ_LIMIT,
      }),
    );
  });

  it('dá o kit inicial quando consegue marcar o personagem e devolve versão real', async () => {
    mockInteractiveTransaction(prisma);
    prisma.character.updateMany.mockResolvedValue({ count: 1 });
    prisma.inventoryItem.createMany.mockResolvedValue({ count: 4 });
    prisma.character.findUnique.mockResolvedValue({
      inventoryVersion: 1,
    } as never);
    const entries = buildStarterInventory('settler');

    await expect(
      repository.grantStarterKitOnce(CHARACTER_ID, entries),
    ).resolves.toEqual({ granted: true, version: 1 });

    expect(prisma.character.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: CHARACTER_ID, starterKitGrantedAt: null },
      }),
    );
    const created = prisma.inventoryItem.createMany.mock.calls[0]?.[0];
    expect(created?.data).toHaveLength(entries.length);
  });

  it('não duplica o kit quando outra leitura já marcou e retorna versão atual do banco', async () => {
    mockInteractiveTransaction(prisma);
    prisma.character.updateMany.mockResolvedValue({ count: 0 });
    prisma.character.findUnique.mockResolvedValue({
      inventoryVersion: 1,
    } as never);

    await expect(
      repository.grantStarterKitOnce(
        CHARACTER_ID,
        buildStarterInventory('harbor'),
      ),
    ).resolves.toEqual({ granted: false, version: 1 });
    expect(prisma.inventoryItem.createMany).not.toHaveBeenCalled();
  });
});
