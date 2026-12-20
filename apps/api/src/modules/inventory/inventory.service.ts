import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CHARACTER_ORIGIN_KEYS,
  type CharacterInventoryResponse,
  CharacterInventoryResponseSchema,
  type CharacterOriginKey,
  EQUIP_SLOTS,
  type EquipSlot,
  INVENTORY_RULES,
  type InventoryItemView,
  ZERO_ATTRIBUTE_ALLOCATION,
  buildInitialAttributes,
  buildStarterInventory,
  computeCharacterDerivedVitals,
  getItemDef,
  qualityBandOf,
} from '@covenant/shared';
import {
  type CharacterInventoryOwner,
  InventoryRepository,
  type PersistedInventoryItem,
} from './inventory.repository';

const LEGACY_ITEM_CATEGORY = 'especial';
const LEGACY_ITEM_RARITY = 'comum';

function isOriginKey(value: string): value is CharacterOriginKey {
  return (CHARACTER_ORIGIN_KEYS as readonly string[]).includes(value);
}

function toEquipSlot(value: string | null): EquipSlot | null {
  if (!value) return null;
  return (EQUIP_SLOTS as readonly string[]).includes(value)
    ? (value as EquipSlot)
    : null;
}

export function toInventoryItemView(
  row: PersistedInventoryItem,
): InventoryItemView {
  const item = getItemDef(row.itemKey);
  return {
    id: row.id,
    itemKey: row.itemKey,
    name: item?.name ?? `Item antigo (${row.itemKey})`,
    category: item?.category ?? LEGACY_ITEM_CATEGORY,
    rarity: item?.baseRarity ?? LEGACY_ITEM_RARITY,
    quantity: row.quantity,
    quality: row.quality,
    qualityBand: qualityBandOf(row.quality),
    durability: row.durability,
    durabilityMax: item?.durabilityMax ?? 0,
    weightKg: item?.weightKg ?? 0,
    slotIndex: row.slotIndex,
    equippedSlot: toEquipSlot(row.equippedSlot),
  };
}

@Injectable()
export class InventoryService {
  constructor(private readonly inventoryRepository: InventoryRepository) {}

  async getInventory(
    accountId: string,
    characterId: string,
  ): Promise<CharacterInventoryResponse> {
    const owner = await this.requireOwner(accountId, characterId);
    const version = await this.ensureStarterKit(owner);
    const rows = await this.inventoryRepository.findBackpackItems(characterId);
    const items = rows.map((row) => toInventoryItemView(row));
    const loadKg = items.reduce(
      (sum, item) => sum + item.weightKg * item.quantity,
      0,
    );
    const attributes =
      owner.attributes ?? buildInitialAttributes(ZERO_ATTRIBUTE_ALLOCATION);
    const capacityKg = computeCharacterDerivedVitals(
      owner.level,
      attributes,
    ).carryCapacityKg;
    return CharacterInventoryResponseSchema.parse({
      characterId,
      slotCount: INVENTORY_RULES.BACKPACK_SLOTS,
      loadKg: Number(loadKg.toFixed(2)),
      capacityKg,
      version,
      items,
    });
  }

  private async requireOwner(
    accountId: string,
    characterId: string,
  ): Promise<CharacterInventoryOwner> {
    const owner = await this.inventoryRepository.findOwnedCharacter(
      characterId,
      accountId,
    );
    if (!owner) {
      throw new NotFoundException('Personagem não encontrado para esta conta.');
    }
    return owner;
  }

  /** Dá o kit inicial na primeira leitura e devolve a versão atual do inventário. */
  private async ensureStarterKit(
    owner: CharacterInventoryOwner,
  ): Promise<number> {
    if (owner.starterKitGrantedAt || !isOriginKey(owner.originKey)) {
      return owner.inventoryVersion;
    }
    const granted = await this.inventoryRepository.grantStarterKitOnce(
      owner.id,
      buildStarterInventory(owner.originKey),
    );
    return granted ? owner.inventoryVersion + 1 : owner.inventoryVersion;
  }
}
