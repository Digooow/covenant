import * as z from 'zod';
import taxonomyData from './audio-taxonomy.data.json';

export const MUSIC_POOLS = ['chilling', 'battle'] as const;
export const MusicPoolSchema = z.enum(MUSIC_POOLS);
export type MusicPool = z.infer<typeof MusicPoolSchema>;
export const MUSIC_POOL_LABELS: Readonly<Record<MusicPool, string>> = taxonomyData.poolLabels;

export const MUSIC_ENERGY_TIERS = ['calm', 'energetic', 'intense'] as const;
export const MusicEnergyTierSchema = z.enum(MUSIC_ENERGY_TIERS);
export type MusicEnergyTier = z.infer<typeof MusicEnergyTierSchema>;
export const MUSIC_ENERGY_TIER_LABELS: Readonly<Record<MusicEnergyTier, string>> =
  taxonomyData.energyTierLabels;

export const MUSIC_CHILLING_FOCUS_FILTERS = ['all', 'calm', 'energetic'] as const;
export const MusicChillingFocusSchema = z.enum(MUSIC_CHILLING_FOCUS_FILTERS);
export type MusicChillingFocus = z.infer<typeof MusicChillingFocusSchema>;
export const MUSIC_CHILLING_FOCUS_LABELS: Readonly<Record<MusicChillingFocus, string>> =
  taxonomyData.chillingFocusLabels;

export const MUSIC_CATEGORIES = [
  'screen',
  'hub',
  'region',
  'city',
  'night',
  'underworld',
  'craft',
  'tavern',
  'lofi',
  'pvp',
  'war',
] as const;
export const MusicCategorySchema = z.enum(MUSIC_CATEGORIES);
export type MusicCategory = z.infer<typeof MusicCategorySchema>;
export const MUSIC_CATEGORY_LABELS: Readonly<Record<MusicCategory, string>> =
  taxonomyData.categoryLabels;
export const MUSIC_CATEGORY_POOL: Readonly<Record<MusicCategory, MusicPool>> =
  taxonomyData.categoryPool as Readonly<Record<MusicCategory, MusicPool>>;

export const MUSIC_SUBCATEGORIES = [
  'abertura-epica',
  'santuario-estudio',
  'campos-serenos',
  'trilha-celtica',
  'aventura-preparacao',
  'vilas-tradicionais',
  'mercados-bazar',
  'vigilia-noturna',
  'cavernas-sombrias',
  'forja-alquimia',
  'fazenda-solar',
  'brinde-celtico',
  'pista-festa',
  'lofi-lounge',
  'synth-trap-foco',
  'anime-power-action',
  'arena-nu-metal',
  'marcha-cerco',
  'hinos-metal-guerra',
] as const;
export const MusicSubcategorySchema = z.enum(MUSIC_SUBCATEGORIES);
export type MusicSubcategory = z.infer<typeof MusicSubcategorySchema>;
export const MUSIC_SUBCATEGORY_LABELS: Readonly<Record<MusicSubcategory, string>> =
  taxonomyData.subcategoryLabels;
export const MUSIC_SUBCATEGORY_CATEGORY: Readonly<Record<MusicSubcategory, MusicCategory>> =
  taxonomyData.subcategoryCategory as Readonly<Record<MusicSubcategory, MusicCategory>>;
