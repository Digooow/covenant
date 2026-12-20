import {
  type AmbientMusicActivity,
  DEFAULT_MUSIC_END_BEHAVIOR,
  type GameMusicState,
  MUSIC_CATEGORY_POOL,
  MUSIC_SUBCATEGORY_CATEGORY,
  type MusicCategory,
  type MusicEndBehavior,
  type MusicEnergyTier,
  type MusicPool,
  type MusicSubcategory,
  type MusicTrackId,
  type PlayerMusicPreferences,
} from '../schemas/audio.schemas';
import soundtrackData from './data/soundtrack-catalog.data.json';

export interface MusicTrackSpec {
  readonly id: MusicTrackId;
  readonly title: string;
  readonly category: MusicCategory;
  readonly subcategory: MusicSubcategory;
  readonly pool: MusicPool;
  readonly energyTier: MusicEnergyTier;
  readonly assetPath: string;
  readonly endBehavior: MusicEndBehavior;
  readonly loop: boolean;
  readonly gain: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly urgentInterrupt: boolean;
  readonly mood: string;
}

const MUSIC_TRACK_RAW: readonly string[] = soundtrackData.tracks;

type TrackRow = [
  MusicTrackId,
  string,
  MusicSubcategory,
  MusicEnergyTier,
  string,
  MusicEndBehavior,
  string,
  string,
  string,
  string,
  string,
];

export const MUSIC_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACK_RAW.map((raw) => {
  const [
    id,
    title,
    subcategory,
    energyTier,
    fileName,
    endBehavior,
    gain,
    fadeInMs,
    fadeOutMs,
    urgentFlag,
    mood,
  ] = raw.split('|') as TrackRow;
  const category = MUSIC_SUBCATEGORY_CATEGORY[subcategory];
  const pool = MUSIC_CATEGORY_POOL[category];
  return {
    id,
    title,
    category,
    subcategory,
    pool,
    energyTier,
    assetPath: `/assets/game/audio/${fileName}`,
    endBehavior,
    loop: endBehavior === 'repeat',
    gain: Number(gain),
    fadeInMs: Number(fadeInMs),
    fadeOutMs: Number(fadeOutMs),
    urgentInterrupt: urgentFlag === '1',
    mood,
  };
});

export const CHILLING_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACKS.filter(
  (track) => track.pool === 'chilling',
);

export const BATTLE_TRACKS: readonly MusicTrackSpec[] = MUSIC_TRACKS.filter(
  (track) => track.pool === 'battle',
);

export const AMBIENT_ACTIVITY_TRACKS: Readonly<
  Record<Exclude<AmbientMusicActivity, 'none'>, MusicTrackId>
> = {
  craft: 'sunlight-loom',
  tavern: 'copper-and-clove',
};

/** Playlists ordenadas de Batalha & Fúria para troca contínua em combate, PvP e guerra. */
export const PVP_COMBAT_PLAYLIST: readonly MusicTrackId[] =
  soundtrackData.pvpCombatPlaylist as readonly MusicTrackId[];

export const PVE_COMBAT_PLAYLIST: readonly MusicTrackId[] =
  soundtrackData.pveCombatPlaylist as readonly MusicTrackId[];

export const WAR_COMBAT_PLAYLIST: readonly MusicTrackId[] =
  soundtrackData.warCombatPlaylist as readonly MusicTrackId[];

export const MUSIC_TRACK_MAP: Readonly<Record<MusicTrackId, MusicTrackSpec>> = Object.fromEntries(
  MUSIC_TRACKS.map((track) => [track.id, track]),
) as Readonly<Record<MusicTrackId, MusicTrackSpec>>;

export const DEFAULT_PLAYER_MUSIC_PREFERENCES: PlayerMusicPreferences = {
  source: 'dynamic',
  chillingFocus: 'all',
  chilling: {
    playMode: DEFAULT_MUSIC_END_BEHAVIOR === 'repeat' ? 'repeat' : 'sequential',
    excludedTrackIds: [],
    pinnedTrackId: null,
  },
  battle: {
    playMode: 'sequential',
    excludedTrackIds: [],
    pinnedTrackId: null,
  },
};

export const INITIAL_GAME_MUSIC_STATE: GameMusicState = {
  screen: 'title',
  timeOfDay: 'day',
  regionId: 'planicie-dos-marcos',
  cityId: null,
  originPreviewKey: null,
  ambientActivity: 'none',
  combatState: 'none',
  warActive: false,
  underAttackByPlayer: false,
  inSubterraneanLayer: false,
  activeWarZone: null,
  lastAttackerName: null,
  combatTrackIndex: 0,
  ambientTrackIndex: 0,
};
