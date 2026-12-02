import * as z from 'zod';
import { CHARACTER_ORIGIN_KEYS } from '../domain/character-presets';

export const MUSIC_TRACK_IDS = [
  'title-theme',
  'hub-ascent',
  'meadow-morning',
  'rising-sun-oaths',
  'city-orchard-bells',
  'kingdom-silent-vigil',
  'fallen-flute',
  'blade-threshold',
  'iron-crown-vow',
] as const;

export const MusicTrackIdSchema = z.enum(MUSIC_TRACK_IDS);
export type MusicTrackId = z.infer<typeof MusicTrackIdSchema>;

export const MUSIC_CATEGORIES = ['screen', 'hub', 'region', 'city', 'night', 'pvp', 'war'] as const;
export const MusicCategorySchema = z.enum(MUSIC_CATEGORIES);
export type MusicCategory = z.infer<typeof MusicCategorySchema>;

export const GAME_SCREEN_CONTEXTS = [
  'title',
  'hub',
  'character-studio',
  'devkit',
  'world',
  'combat',
] as const;
export const GameScreenContextSchema = z.enum(GAME_SCREEN_CONTEXTS);
export type GameScreenContext = z.infer<typeof GameScreenContextSchema>;

export const WORLD_TIME_PHASES = ['dawn', 'day', 'dusk', 'night'] as const;
export const WorldTimeOfDaySchema = z.enum(WORLD_TIME_PHASES);
export type WorldTimeOfDay = z.infer<typeof WorldTimeOfDaySchema>;

export const WORLD_REGION_IDS = [
  'planicie-dos-marcos',
  'enseada-da-brisa',
  'passo-de-granito',
  'vale-de-aurel',
  'subsolo-cavernas',
] as const;
export const RegionIdSchema = z.enum(WORLD_REGION_IDS);
export type RegionId = z.infer<typeof RegionIdSchema>;

export const WORLD_CITY_IDS = [
  'porto-alvor',
  'cidadela-costeira',
  'cidadela-do-pacto',
  'bastiao-serrano',
] as const;
export const CityIdSchema = z.enum(WORLD_CITY_IDS);
export type CityId = z.infer<typeof CityIdSchema>;

export const COMBAT_MUSIC_STATES = [
  'none',
  'pve',
  'pvp-engaged',
  'pvp-under-attack',
  'guild-war',
] as const;
export const CombatMusicStateSchema = z.enum(COMBAT_MUSIC_STATES);
export type CombatMusicState = z.infer<typeof CombatMusicStateSchema>;

export const GameMusicStateSchema = z
  .object({
    screen: GameScreenContextSchema,
    timeOfDay: WorldTimeOfDaySchema,
    regionId: RegionIdSchema,
    cityId: CityIdSchema.nullable(),
    originPreviewKey: z.enum(CHARACTER_ORIGIN_KEYS).nullable(),
    combatState: CombatMusicStateSchema,
    warActive: z.boolean(),
    underAttackByPlayer: z.boolean(),
    inSubterraneanLayer: z.boolean(),
    activeWarZone: z.string().max(80).nullable(),
    lastAttackerName: z.string().max(48).nullable(),
  })
  .strict();

export type GameMusicState = z.infer<typeof GameMusicStateSchema>;

function simpleAudioEvent<T extends string>(type: T) {
  return z.object({ type: z.literal(type) }).strict();
}

export const GameAudioEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('screen.changed'), screen: GameScreenContextSchema }).strict(),
  z
    .object({ type: z.literal('origin.previewed'), originKey: z.enum(CHARACTER_ORIGIN_KEYS) })
    .strict(),
  z
    .object({
      type: z.literal('world.entered'),
      regionId: RegionIdSchema,
      cityId: CityIdSchema.nullable().optional(),
      timeOfDay: WorldTimeOfDaySchema.optional(),
      inSubterraneanLayer: z.boolean().optional(),
    })
    .strict(),
  z.object({ type: z.literal('region.entered'), regionId: RegionIdSchema }).strict(),
  z.object({ type: z.literal('city.entered'), cityId: CityIdSchema }).strict(),
  simpleAudioEvent('city.exited'),
  z.object({ type: z.literal('time.changed'), timeOfDay: WorldTimeOfDaySchema }).strict(),
  z.object({ type: z.literal('layer.changed'), inSubterraneanLayer: z.boolean() }).strict(),
  simpleAudioEvent('combat.pve.started'),
  simpleAudioEvent('combat.ended'),
  simpleAudioEvent('pvp.entered'),
  simpleAudioEvent('pvp.exited'),
  z
    .object({
      type: z.literal('player.attacked'),
      attackerName: z.string().trim().min(1).max(48).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('war.started'),
      zoneName: z.string().trim().min(1).max(80).optional(),
    })
    .strict(),
  simpleAudioEvent('war.ended'),
  simpleAudioEvent('state.reset'),
]);

export type GameAudioEvent = z.infer<typeof GameAudioEventSchema>;
