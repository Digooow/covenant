import { NotFoundException } from '@nestjs/common';
import { INVENTORY_RULES } from '@covenant/shared';
import type {
  InventoryRepository,
  PersistedInventoryItem,
} from './inventory.repository';
import { InventoryService, toInventoryItemView } from './inventory.service';

const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const ITEM_ID = '770e8400-e29b-41d4-a716-446655440000';

const ATTRIBUTES = {
  physique: 5,
  dexterity: 5,
  stamina: 5,
  magic: 5,
  perception: 5,
  willpower: 5,
  handling: 5,
};

function ownerFixture(starterKitGrantedAt: Date | null) {
  return {
    id: CHARACTER_ID,
    originKey: 'settler',
    level: 1,
    inventoryVersion: 0,
    starterKitGrantedAt,
    attributes: ATTRIBUTES,
  };
}

function rowFixture(
  overrides?: Partial<PersistedInventoryItem>,
): PersistedInventoryItem {
  return {
    id: ITEM_ID,
    itemKey: 'travel_ration',
    quantity: 3,
    quality: 25,
    durability: null,
    slotIndex: 2,
    equippedSlot: null,
    ...overrides,
  };
}

describe('InventoryService', () => {
  let repository: jest.Mocked<
    Pick<
      InventoryRepository,
      'findOwnedCharacter' | 'findBackpackItems' | 'grantStarterKitOnce'
    >
  >;
  let service: InventoryService;

  beforeEach(() => {
    repository = {
      findOwnedCharacter: jest.fn(),
      findBackpackItems: jest.fn(),
      grantStarterKitOnce: jest.fn(),
    };
    service = new InventoryService(
      repository as unknown as InventoryRepository,
    );
  });

  it('recusa personagem de outra conta', async () => {
    repository.findOwnedCharacter.mockResolvedValue(null);
    await expect(
      service.getInventory(ACCOUNT_ID, CHARACTER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('dá o kit inicial na primeira leitura e devolve a versão real em leituras concorrentes', async () => {
    repository.findOwnedCharacter.mockResolvedValue(ownerFixture(null));
    repository.grantStarterKitOnce
      .mockResolvedValueOnce({ granted: true, version: 1 })
      .mockResolvedValueOnce({ granted: false, version: 1 });
    repository.findBackpackItems.mockResolvedValue([rowFixture()]);

    const [first, second] = await Promise.all([
      service.getInventory(ACCOUNT_ID, CHARACTER_ID),
      service.getInventory(ACCOUNT_ID, CHARACTER_ID),
    ]);

    expect(repository.grantStarterKitOnce).toHaveBeenCalledWith(
      CHARACTER_ID,
      expect.arrayContaining([
        expect.objectContaining({ itemKey: 'settler_garb' }),
      ]),
    );
    expect(first.version).toBe(1);
    expect(second.version).toBe(1);
    expect(first.slotCount).toBe(INVENTORY_RULES.BACKPACK_SLOTS);
    expect(first.capacityKg).toBeCloseTo(43.5, 6);
    expect(first.loadKg).toBeCloseTo(0.9, 6);
  });

  it('não tenta dar o kit de novo quando já foi dado', async () => {
    repository.findOwnedCharacter.mockResolvedValue(ownerFixture(new Date()));
    repository.findBackpackItems.mockResolvedValue([]);

    const result = await service.getInventory(ACCOUNT_ID, CHARACTER_ID);

    expect(repository.grantStarterKitOnce).not.toHaveBeenCalled();
    expect(result.items).toEqual([]);
  });

  it('mostra item fora do catálogo como item antigo, sem quebrar a leitura', () => {
    const view = toInventoryItemView(
      rowFixture({ itemKey: 'removido', equippedSlot: 'xpto' }),
    );
    expect(view).toMatchObject({
      name: 'Item antigo (removido)',
      category: 'especial',
      weightKg: 0,
      equippedSlot: null,
    });
  });

  it('traz nome, faixa de qualidade e durabilidade máxima do catálogo', () => {
    const view = toInventoryItemView(
      rowFixture({
        itemKey: 'machado_ferro',
        quantity: 1,
        quality: 72,
        durability: 150,
      }),
    );
    expect(view).toMatchObject({
      name: 'Machado de Ferro',
      qualityBand: 'excelente',
      durability: 150,
      durabilityMax: 200,
      rarity: 'incomum',
    });
  });
});
