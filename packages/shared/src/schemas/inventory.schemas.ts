import * as z from 'zod';
import { EQUIP_SLOTS, ITEM_CATEGORIES } from '../domain/item-catalog';
import { QUALITY_BANDS, QUALITY_LIMITS, RARITY_TIERS } from '../domain/item-rarity';

export const ItemCategorySchema = z.enum(ITEM_CATEGORIES);
export const EquipSlotSchema = z.enum(EQUIP_SLOTS);
export const RarityTierSchema = z.enum(RARITY_TIERS);
export const QualityBandSchema = z.enum(QUALITY_BANDS);

export const InventoryItemViewSchema = z
  .object({
    id: z.uuid(),
    itemKey: z.string().min(1).max(48),
    name: z.string().min(1),
    category: ItemCategorySchema,
    rarity: RarityTierSchema,
    quantity: z.number().int().positive(),
    quality: z.number().int().min(QUALITY_LIMITS.MIN).max(QUALITY_LIMITS.MAX),
    qualityBand: QualityBandSchema,
    durability: z.number().int().nonnegative().nullable(),
    durabilityMax: z.number().int().nonnegative(),
    weightKg: z.number().nonnegative(),
    slotIndex: z.number().int().nonnegative().nullable(),
    equippedSlot: EquipSlotSchema.nullable(),
  })
  .strict();

export type InventoryItemView = z.infer<typeof InventoryItemViewSchema>;

export const CharacterInventoryResponseSchema = z
  .object({
    characterId: z.uuid(),
    slotCount: z.number().int().positive(),
    loadKg: z.number().nonnegative(),
    capacityKg: z.number().positive(),
    version: z.number().int().nonnegative(),
    items: z.array(InventoryItemViewSchema),
  })
  .strict();

export type CharacterInventoryResponse = z.infer<typeof CharacterInventoryResponseSchema>;

export const CharacterSkillViewSchema = z
  .object({
    skillId: z.string().min(1).max(48),
    rank: z.number().int().nonnegative(),
    xp: z.number().int().nonnegative(),
    xpToNext: z.number().int().positive(),
  })
  .strict();

export type CharacterSkillView = z.infer<typeof CharacterSkillViewSchema>;

export const CharacterSkillsResponseSchema = z
  .object({
    characterId: z.uuid(),
    skills: z.array(CharacterSkillViewSchema),
  })
  .strict();

export type CharacterSkillsResponse = z.infer<typeof CharacterSkillsResponseSchema>;
