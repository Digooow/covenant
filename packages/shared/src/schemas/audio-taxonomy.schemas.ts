import * as z from 'zod';

export const MUSIC_POOLS = ['chilling', 'battle'] as const;
export const MusicPoolSchema = z.enum(MUSIC_POOLS);
export type MusicPool = z.infer<typeof MusicPoolSchema>;

export const MUSIC_POOL_LABELS: Readonly<Record<MusicPool, string>> = {
  chilling: 'Chilling / Relaxante',
  battle: 'Batalha & Fúria',
};

export const MUSIC_ENERGY_TIERS = ['calm', 'energetic', 'intense'] as const;
export const MusicEnergyTierSchema = z.enum(MUSIC_ENERGY_TIERS);
export type MusicEnergyTier = z.infer<typeof MusicEnergyTierSchema>;

export const MUSIC_ENERGY_TIER_LABELS: Readonly<Record<MusicEnergyTier, string>> = {
  calm: 'Calma & Atmosférica',
  energetic: 'Energética (Farm & Festa)',
  intense: 'Combate & Adrenalina',
};

export const MUSIC_CHILLING_FOCUS_FILTERS = ['all', 'calm', 'energetic'] as const;
export const MusicChillingFocusSchema = z.enum(MUSIC_CHILLING_FOCUS_FILTERS);
export type MusicChillingFocus = z.infer<typeof MusicChillingFocusSchema>;

export const MUSIC_CHILLING_FOCUS_LABELS: Readonly<Record<MusicChillingFocus, string>> = {
  all: 'Todas Chilling',
  calm: 'Só Calmas',
  energetic: 'Só Energéticas',
};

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

export const MUSIC_CATEGORY_LABELS: Readonly<Record<MusicCategory, string>> = {
  screen: 'Abertura',
  hub: 'Portal & Estúdio',
  region: 'Regiões & Aventura',
  city: 'Cidades & Mercados',
  night: 'Noite & Ruínas',
  underworld: 'Cavernas & Submundo',
  craft: 'Ofícios & Fazenda',
  tavern: 'Taverna & Festa',
  lofi: 'Chill, Lo-Fi & Synth Moderno',
  pvp: 'Combate & Arena PvP',
  war: 'Guerra, Cerco & Boss Raid',
};

export const MUSIC_CATEGORY_POOL: Readonly<Record<MusicCategory, MusicPool>> = {
  screen: 'chilling',
  hub: 'chilling',
  region: 'chilling',
  city: 'chilling',
  night: 'chilling',
  underworld: 'chilling',
  craft: 'chilling',
  tavern: 'chilling',
  lofi: 'chilling',
  pvp: 'battle',
  war: 'battle',
};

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

export const MUSIC_SUBCATEGORY_LABELS: Readonly<Record<MusicSubcategory, string>> = {
  'abertura-epica': 'Abertura Épica Calma',
  'santuario-estudio': 'Santuário, Portal & Estúdio',
  'campos-serenos': 'Campos & Vales Serenos',
  'trilha-celtica': 'Folk Céltico & Estrada',
  'aventura-preparacao': 'Aventura, Tela de Espera & Preparação',
  'vilas-tradicionais': 'Vilas, Fontes & Sinos',
  'mercados-bazar': 'Mercados Solares & Bazar Étnico',
  'vigilia-noturna': 'Vigília Noturna & Ruínas',
  'cavernas-sombrias': 'Cavernas & Câmara Sombria',
  'forja-alquimia': 'Forja, Bancada & Alquimia',
  'fazenda-solar': 'Fazenda, Tear & Ritmo Solar',
  'brinde-celtico': 'Taverna Céltica & Brinde',
  'pista-festa': 'Pista Pop, Synth & Easter Egg',
  'lofi-lounge': 'Lo-Fi, Bossa & Chillhop',
  'synth-trap-foco': 'Dream Synth & Trap Foco',
  'anime-power-action': 'Anime Rock & Ação Heroica',
  'arena-nu-metal': 'Arena Rock, Nu-Metal & Metalcore',
  'marcha-cerco': 'Marcha & Cerco Orquestral',
  'hinos-metal-guerra': 'Power Metal & Hinos de Guerra',
};

export const MUSIC_SUBCATEGORY_CATEGORY: Readonly<Record<MusicSubcategory, MusicCategory>> = {
  'abertura-epica': 'screen',
  'santuario-estudio': 'hub',
  'campos-serenos': 'region',
  'trilha-celtica': 'region',
  'aventura-preparacao': 'region',
  'vilas-tradicionais': 'city',
  'mercados-bazar': 'city',
  'vigilia-noturna': 'night',
  'cavernas-sombrias': 'underworld',
  'forja-alquimia': 'craft',
  'fazenda-solar': 'craft',
  'brinde-celtico': 'tavern',
  'pista-festa': 'tavern',
  'lofi-lounge': 'lofi',
  'synth-trap-foco': 'lofi',
  'anime-power-action': 'pvp',
  'arena-nu-metal': 'pvp',
  'marcha-cerco': 'war',
  'hinos-metal-guerra': 'war',
};
