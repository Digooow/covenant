import {
  DEFAULT_MUSIC_END_BEHAVIOR,
  type GameMusicState,
  MUSIC_CATEGORIES,
  MUSIC_CATEGORY_LABELS,
  MUSIC_CATEGORY_POOL,
  MUSIC_SELECTION_ADAPTIVE,
  MUSIC_SUBCATEGORIES,
  MUSIC_SUBCATEGORY_CATEGORY,
  MUSIC_SUBCATEGORY_LABELS,
  type MusicCategory,
  type MusicEndBehavior,
  MusicEndBehaviorSchema,
  type MusicPool,
  type MusicPoolPlayMode,
  type MusicSelection,
  MusicSelectionSchema,
  type MusicSubcategory,
  type MusicTrackId,
  type PlayerMusicPreferences,
} from '../schemas/audio.schemas';
import {
  BATTLE_TRACKS,
  CHILLING_TRACKS,
  DEFAULT_PLAYER_MUSIC_PREFERENCES,
  MUSIC_TRACK_MAP,
  type MusicTrackSpec,
  PVE_COMBAT_PLAYLIST,
  PVP_COMBAT_PLAYLIST,
  WAR_COMBAT_PLAYLIST,
} from './soundtrack-catalog';
import {
  type MusicResolution,
  resolveActiveMusicPool,
  resolveActiveMusicResolution,
} from './soundtrack-director';
import { resolveCombatPlaylistKind } from './soundtrack-events';
import {
  applyPoolPlayMode,
  buildOrderedPoolQueue,
  parsePlayerMusicPreferences,
  resolveAllowedTracksForPool,
} from './soundtrack-player';

export {
  type PoolTrackMutationResult,
  parsePlayerMusicPreferences,
  resolveAllowedTracksForPool,
  setPoolPinnedTrack,
  setTrackAllowedInPool,
} from './soundtrack-player';

export interface MusicTrackSubcategoryGroup {
  readonly subcategory: MusicSubcategory;
  readonly label: string;
  readonly tracks: readonly MusicTrackSpec[];
}

export interface MusicTrackGroup {
  readonly category: MusicCategory;
  readonly label: string;
  readonly pool: MusicPool;
  readonly subcategories: readonly MusicTrackSubcategoryGroup[];
  readonly tracks: readonly MusicTrackSpec[];
}

export interface MusicTrackOptgroupSpec {
  readonly key: string;
  readonly pool: MusicPool;
  readonly category: MusicCategory;
  readonly subcategory: MusicSubcategory;
  readonly label: string;
  readonly tracks: readonly MusicTrackSpec[];
}

const MANUAL_SELECTION_PRIORITY = 60;

/** Faixas agrupadas por categoria e subcategoria, na ordem canônica, para UI e seletores. */
export const MUSIC_TRACK_GROUPS: readonly MusicTrackGroup[] = MUSIC_CATEGORIES.map((category) => {
  const categoryTracks = [...CHILLING_TRACKS, ...BATTLE_TRACKS].filter(
    (track) => track.category === category,
  );
  const subcategories = MUSIC_SUBCATEGORIES.filter(
    (sub) => MUSIC_SUBCATEGORY_CATEGORY[sub] === category,
  )
    .map((subcategory) => ({
      subcategory,
      label: MUSIC_SUBCATEGORY_LABELS[subcategory],
      tracks: categoryTracks.filter((track) => track.subcategory === subcategory),
    }))
    .filter((sub) => sub.tracks.length > 0);
  return {
    category,
    label: MUSIC_CATEGORY_LABELS[category],
    pool: MUSIC_CATEGORY_POOL[category],
    subcategories,
    tracks: categoryTracks,
  };
}).filter((group) => group.tracks.length > 0);

/** Subgrupos planos por Categoria -> Subcategoria para `<optgroup>` sem perder a hierarquia. */
export const MUSIC_TRACK_OPTGROUPS: readonly MusicTrackOptgroupSpec[] = MUSIC_TRACK_GROUPS.flatMap(
  (group) =>
    group.subcategories.map((sub) => ({
      key: `${group.category}:${sub.subcategory}`,
      pool: group.pool,
      category: group.category,
      subcategory: sub.subcategory,
      label: `${group.pool === 'battle' ? 'Batalha' : 'Chilling'} · ${group.label} — ${sub.label}`,
      tracks: sub.tracks,
    })),
);

export function parseMusicSelection(raw: unknown): MusicSelection {
  const parsed = MusicSelectionSchema.safeParse(raw);
  return parsed.success ? parsed.data : MUSIC_SELECTION_ADAPTIVE;
}

export function parseMusicEndBehavior(raw: unknown): MusicEndBehavior {
  const parsed = MusicEndBehaviorSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_MUSIC_END_BEHAVIOR;
}

function resolveBattlePlaylistIds(state: GameMusicState): readonly MusicTrackId[] {
  const kind = resolveCombatPlaylistKind(state);
  if (kind === 'war') return WAR_COMBAT_PLAYLIST;
  if (kind === 'pvp') return PVP_COMBAT_PLAYLIST;
  return PVE_COMBAT_PLAYLIST;
}

function resolveEffectivePlayMode(
  poolConfig: PlayerMusicPreferences[MusicPool],
  endBehavior: MusicEndBehavior,
): MusicPoolPlayMode {
  if (endBehavior === 'advance' && poolConfig.playMode === 'repeat') {
    return 'sequential';
  }
  return poolConfig.playMode;
}

function resolveBattlePoolResolution(
  state: GameMusicState,
  adaptive: MusicResolution,
  preferences: PlayerMusicPreferences,
  endBehavior: MusicEndBehavior,
): MusicResolution {
  const poolConfig = preferences.battle;
  const playMode = resolveEffectivePlayMode(poolConfig, endBehavior);
  const allowedTracks = resolveAllowedTracksForPool('battle', preferences);
  const anchorTrackId =
    preferences.source === 'custom' && poolConfig.pinnedTrackId ? poolConfig.pinnedTrackId : null;

  const queue = buildOrderedPoolQueue({
    anchorTrackId,
    allowedTracks,
    preferredOrderIds: resolveBattlePlaylistIds(state),
    playMode,
  });
  const idx = playMode === 'repeat' ? 0 : state.combatTrackIndex % queue.length;
  const chosen = queue[idx] ?? adaptive.track;
  const contextLabel =
    preferences.source === 'custom' ? 'Batalha Personalizada' : adaptive.contextLabel;
  return {
    ...adaptive,
    contextLabel,
    track: applyPoolPlayMode(chosen, playMode),
  };
}

function resolveChillingPoolResolution(
  state: GameMusicState,
  adaptive: MusicResolution,
  preferences: PlayerMusicPreferences,
  endBehavior: MusicEndBehavior,
): MusicResolution {
  const poolConfig = preferences.chilling;
  const playMode = resolveEffectivePlayMode(poolConfig, endBehavior);
  const allowedTracks = resolveAllowedTracksForPool('chilling', preferences);

  const isCustomSource = preferences.source === 'custom';
  const prefersAdaptive =
    !isCustomSource && allowedTracks.some((track) => track.id === adaptive.track.id);
  const anchorTrackId = prefersAdaptive
    ? adaptive.track.id
    : (poolConfig.pinnedTrackId ?? allowedTracks[0]?.id ?? null);

  const sameCategoryIds = allowedTracks
    .filter((track) => track.category === adaptive.track.category)
    .map((track) => track.id);
  const queue = buildOrderedPoolQueue({
    anchorTrackId,
    allowedTracks,
    preferredOrderIds: sameCategoryIds,
    playMode,
  });

  const idx = playMode === 'repeat' ? 0 : state.ambientTrackIndex % queue.length;
  const chosen = queue[idx] ?? allowedTracks[0] ?? adaptive.track;
  const contextLabel = isCustomSource ? 'Player Chilling' : adaptive.contextLabel;
  return {
    ...adaptive,
    contextLabel,
    track: applyPoolPlayMode(chosen, playMode),
  };
}

/**
 * Resolve a faixa reproduzível respeitando cenários, eventos, player personalizado e isolamento estrito:
 * - Combate, PvP e Guerra sempre operam exclusivamente no pool `battle`.
 * - Listas `chilling` operam exclusivamente no pool `chilling`, nunca incluindo faixas `battle`.
 */
export function resolvePlayableMusicResolution(
  state: GameMusicState,
  selection: MusicSelection,
  endBehavior: MusicEndBehavior = DEFAULT_MUSIC_END_BEHAVIOR,
  playerPreferences: PlayerMusicPreferences = DEFAULT_PLAYER_MUSIC_PREFERENCES,
): MusicResolution {
  const sanitizedPrefs = parsePlayerMusicPreferences(playerPreferences);
  const adaptive = resolveActiveMusicResolution(state);

  if (adaptive.track.urgentInterrupt) {
    const battleEndMode = sanitizedPrefs.battle.playMode === 'repeat' ? 'repeat' : 'advance';
    return resolveBattlePoolResolution(state, adaptive, sanitizedPrefs, battleEndMode);
  }

  if (selection === MUSIC_SELECTION_ADAPTIVE) {
    const activePool = resolveActiveMusicPool(state);
    if (activePool === 'battle') {
      return resolveBattlePoolResolution(state, adaptive, sanitizedPrefs, endBehavior);
    }
    return resolveChillingPoolResolution(state, adaptive, sanitizedPrefs, endBehavior);
  }

  const manualTrack = MUSIC_TRACK_MAP[selection];
  const playMode: MusicPoolPlayMode = endBehavior === 'repeat' ? 'repeat' : 'sequential';
  return {
    track: applyPoolPlayMode(manualTrack, playMode),
    priority: MANUAL_SELECTION_PRIORITY,
    reason: 'Escolha manual do jogador',
    contextLabel: 'Seleção manual',
  };
}

/** Avança para a próxima faixa permitida dentro do MESMO pool (`chilling` ou `battle`). */
export function resolveNextMusicSelection(
  selection: MusicSelection,
  currentTrackId: MusicTrackSpec['id'],
  playerPreferences: PlayerMusicPreferences = DEFAULT_PLAYER_MUSIC_PREFERENCES,
): MusicSelection {
  const anchorId = selection === MUSIC_SELECTION_ADAPTIVE ? currentTrackId : selection;
  const anchorTrack = MUSIC_TRACK_MAP[anchorId];
  const poolTracks = resolveAllowedTracksForPool(anchorTrack.pool, playerPreferences);
  const currentIndex = poolTracks.findIndex((track) => track.id === anchorId);
  const nextTrack = poolTracks[(currentIndex + 1) % poolTracks.length];
  return nextTrack?.id ?? anchorId;
}
