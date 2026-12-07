import * as z from 'zod';
import { CHARACTER_ORIGIN_KEYS } from '../domain/character-presets';
import { MusicChillingFocusSchema } from './audio-taxonomy.schemas';

export * from './audio-taxonomy.schemas';

export const MUSIC_TRACK_IDS = [
  'title-theme',
  'hub-ascent',
  'meadow-morning',
  'paz-do-campo',
  'iron-and-willow',
  'march-unyielding',
  'rising-sun-oaths',
  'ultimate-call',
  'city-orchard-bells',
  'blade-threshold',
  'village-market-stroll',
  'village-well',
  'cobblestone-mornings',
  'midday-veranda',
  'kingdom-silent-vigil',
  'fallen-flute',
  'merchants-midnight-shelf',
  'decree-of-stone',
  'weight-of-ore',
  'claim-the-throne',
  'iron-bites-dark',
  'bottled-sunlight',
  'hearth-and-hammer',
  'iron-and-ember',
  'measured-glass-root',
  'sunlight-loom',
  'temper-and-quench',
  'alchemists-counting-room',
  'carpenters-afternoon',
  'sabado-de-zoeira',
  'veste-grise',
  'copper-and-clove',
  'apothecarys-table',
  'gods-complain',
  'covenant-reigns',
  'iron-crown-vow',
  'claim-the-crown',
  'iron-siege-decree',
] as const;

export const MusicTrackIdSchema = z.enum(MUSIC_TRACK_IDS);
export type MusicTrackId = z.infer<typeof MusicTrackIdSchema>;

export const MUSIC_END_BEHAVIORS = ['repeat', 'advance'] as const;
export const MusicEndBehaviorSchema = z.enum(MUSIC_END_BEHAVIORS);
export type MusicEndBehavior = z.infer<typeof MusicEndBehaviorSchema>;
export const DEFAULT_MUSIC_END_BEHAVIOR: MusicEndBehavior = 'repeat';

export const MUSIC_POOL_PLAY_MODES = ['repeat', 'sequential', 'shuffle'] as const;
export const MusicPoolPlayModeSchema = z.enum(MUSIC_POOL_PLAY_MODES);
export type MusicPoolPlayMode = z.infer<typeof MusicPoolPlayModeSchema>;

export const MUSIC_POOL_PLAY_MODE_LABELS: Readonly<Record<MusicPoolPlayMode, string>> = {
  repeat: 'Repetir faixa',
  sequential: 'Playlist em ordem',
  shuffle: 'Playlist aleatória',
};

export const MUSIC_PLAYER_SOURCES = ['dynamic', 'custom'] as const;
export const MusicPlayerSourceSchema = z.enum(MUSIC_PLAYER_SOURCES);
export type MusicPlayerSource = z.infer<typeof MusicPlayerSourceSchema>;

export const MUSIC_PLAYER_SOURCE_LABELS: Readonly<Record<MusicPlayerSource, string>> = {
  dynamic: 'Mapa & Eventos (Oficial)',
  custom: 'Player Personalizado',
};

export const MusicPoolPreferencesSchema = z
  .object({
    playMode: MusicPoolPlayModeSchema,
    excludedTrackIds: z.array(MusicTrackIdSchema),
    pinnedTrackId: MusicTrackIdSchema.nullable(),
  })
  .strict();

export type MusicPoolPreferences = z.infer<typeof MusicPoolPreferencesSchema>;

export const PlayerMusicPreferencesSchema = z
  .object({
    source: MusicPlayerSourceSchema,
    chillingFocus: MusicChillingFocusSchema,
    chilling: MusicPoolPreferencesSchema,
    battle: MusicPoolPreferencesSchema,
  })
  .strict();

export type PlayerMusicPreferences = z.infer<typeof PlayerMusicPreferencesSchema>;

/** Seleção rápida do jogador: `adaptive` segue o diretor/player; um id reproduz a faixa escolhida. */
export const MUSIC_SELECTION_ADAPTIVE = 'adaptive';
export const MusicSelectionSchema = z.union([
  z.literal(MUSIC_SELECTION_ADAPTIVE),
  MusicTrackIdSchema,
]);
export type MusicSelection = z.infer<typeof MusicSelectionSchema>;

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

export const AMBIENT_MUSIC_ACTIVITIES = ['none', 'craft', 'tavern'] as const;
export const AmbientMusicActivitySchema = z.enum(AMBIENT_MUSIC_ACTIVITIES);
export type AmbientMusicActivity = z.infer<typeof AmbientMusicActivitySchema>;

export const AMBIENT_MUSIC_ACTIVITY_LABELS: Readonly<Record<AmbientMusicActivity, string>> = {
  none: 'Exploração Livre',
  craft: 'Ofícios & Fazenda',
  tavern: 'Taverna & Festa',
};

export const GameMusicStateSchema = z
  .object({
    screen: GameScreenContextSchema,
    timeOfDay: WorldTimeOfDaySchema,
    regionId: RegionIdSchema,
    cityId: CityIdSchema.nullable(),
    originPreviewKey: z.enum(CHARACTER_ORIGIN_KEYS).nullable(),
    ambientActivity: AmbientMusicActivitySchema,
    combatState: CombatMusicStateSchema,
    warActive: z.boolean(),
    underAttackByPlayer: z.boolean(),
    inSubterraneanLayer: z.boolean(),
    activeWarZone: z.string().max(80).nullable(),
    lastAttackerName: z.string().max(48).nullable(),
    combatTrackIndex: z.number().int().min(0),
    ambientTrackIndex: z.number().int().min(0),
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
  z.object({ type: z.literal('activity.changed'), activity: AmbientMusicActivitySchema }).strict(),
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
  simpleAudioEvent('track.ended'),
  simpleAudioEvent('state.reset'),
]);

export type GameAudioEvent = z.infer<typeof GameAudioEventSchema>;

export const BACKGROUND_AUDIO_MODES = ['off', 'low', 'keep'] as const;
export const BackgroundAudioModeSchema = z.enum(BACKGROUND_AUDIO_MODES);
export type BackgroundAudioMode = z.infer<typeof BackgroundAudioModeSchema>;

export const DEFAULT_BACKGROUND_MUSIC_MODE: BackgroundAudioMode = 'off';
export const DEFAULT_BACKGROUND_SFX_MODE: BackgroundAudioMode = 'off';
export const BACKGROUND_AUDIO_LOW_VOLUME_RATIO = 0.25;

const BACKGROUND_AUDIO_VOLUME_FACTORS: Readonly<Record<BackgroundAudioMode, number>> = {
  off: 0,
  low: BACKGROUND_AUDIO_LOW_VOLUME_RATIO,
  keep: 1,
};

export function resolveBackgroundVolumeFactor(
  mode: BackgroundAudioMode,
  isInBackground: boolean,
): number {
  if (!isInBackground) {
    return 1;
  }
  return BACKGROUND_AUDIO_VOLUME_FACTORS[mode];
}
