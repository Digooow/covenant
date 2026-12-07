import {
  type MusicEndBehavior,
  type MusicPool,
  type MusicPoolPlayMode,
  type MusicTrackId,
  type PlayerMusicPreferences,
  PlayerMusicPreferencesSchema,
} from '../schemas/audio.schemas';
import {
  BATTLE_TRACKS,
  CHILLING_TRACKS,
  DEFAULT_PLAYER_MUSIC_PREFERENCES,
  MUSIC_TRACK_MAP,
  type MusicTrackSpec,
} from './soundtrack-catalog';

export interface PoolTrackMutationResult {
  readonly ok: boolean;
  readonly reason?: 'cross-pool-rejected' | 'last-track-in-pool';
  readonly preferences: PlayerMusicPreferences;
}

function sanitizePoolConfig(
  pool: MusicPool,
  rawConfig: PlayerMusicPreferences[MusicPool],
  fallbackPlayMode: MusicPoolPlayMode,
): PlayerMusicPreferences[MusicPool] {
  const poolTracks = pool === 'chilling' ? CHILLING_TRACKS : BATTLE_TRACKS;
  const seen = new Set<MusicTrackId>();
  const validExcluded: MusicTrackId[] = [];
  for (const id of rawConfig.excludedTrackIds) {
    if (MUSIC_TRACK_MAP[id]?.pool === pool && !seen.has(id)) {
      seen.add(id);
      validExcluded.push(id);
    }
  }
  const sanitizedExcluded = validExcluded.length >= poolTracks.length ? [] : validExcluded;
  const pinnedValid =
    rawConfig.pinnedTrackId && MUSIC_TRACK_MAP[rawConfig.pinnedTrackId]?.pool === pool
      ? rawConfig.pinnedTrackId
      : null;

  return {
    playMode: rawConfig.playMode ?? fallbackPlayMode,
    excludedTrackIds: sanitizedExcluded,
    pinnedTrackId: pinnedValid,
  };
}

/** Valida preferências completas do Player Personalizado garantindo isolamento estrito entre pools. */
export function parsePlayerMusicPreferences(raw: unknown): PlayerMusicPreferences {
  const parsed = PlayerMusicPreferencesSchema.safeParse(raw);
  if (!parsed.success) {
    return DEFAULT_PLAYER_MUSIC_PREFERENCES;
  }
  return {
    source: parsed.data.source,
    chillingFocus: parsed.data.chillingFocus,
    chilling: sanitizePoolConfig('chilling', parsed.data.chilling, 'repeat'),
    battle: sanitizePoolConfig('battle', parsed.data.battle, 'sequential'),
  };
}

/** Atualiza faixa favorita/fixada dentro de um pool, rejeitando faixas de outro pool. */
export function setPoolPinnedTrack(
  preferences: PlayerMusicPreferences,
  pool: MusicPool,
  trackId: MusicTrackId | null,
): PoolTrackMutationResult {
  if (trackId !== null && MUSIC_TRACK_MAP[trackId].pool !== pool) {
    return { ok: false, reason: 'cross-pool-rejected', preferences };
  }
  const current = preferences[pool];
  const nextExcluded =
    trackId === null
      ? current.excludedTrackIds
      : current.excludedTrackIds.filter((id) => id !== trackId);
  return {
    ok: true,
    preferences: {
      ...preferences,
      [pool]: {
        ...current,
        pinnedTrackId: trackId,
        excludedTrackIds: nextExcluded,
      },
    },
  };
}

/** Habilita (`Ouvir`) ou bloqueia (`Nunca tocar`) uma faixa dentro de seu próprio pool. */
export function setTrackAllowedInPool(
  preferences: PlayerMusicPreferences,
  pool: MusicPool,
  trackId: MusicTrackId,
  allowed: boolean,
): PoolTrackMutationResult {
  if (MUSIC_TRACK_MAP[trackId].pool !== pool) {
    return { ok: false, reason: 'cross-pool-rejected', preferences };
  }
  const poolTracks = pool === 'chilling' ? CHILLING_TRACKS : BATTLE_TRACKS;
  const current = preferences[pool];
  const excludedSet = new Set(current.excludedTrackIds);

  if (allowed) {
    excludedSet.delete(trackId);
    return {
      ok: true,
      preferences: {
        ...preferences,
        [pool]: { ...current, excludedTrackIds: Array.from(excludedSet) },
      },
    };
  }

  excludedSet.add(trackId);
  if (excludedSet.size >= poolTracks.length) {
    return { ok: false, reason: 'last-track-in-pool', preferences };
  }
  return {
    ok: true,
    preferences: {
      ...preferences,
      [pool]: {
        ...current,
        excludedTrackIds: Array.from(excludedSet),
        pinnedTrackId: current.pinnedTrackId === trackId ? null : current.pinnedTrackId,
      },
    },
  };
}

/** Retorna apenas as faixas permitidas (`não excluídas`) dentro do pool solicitado. */
export function resolveAllowedTracksForPool(
  pool: MusicPool,
  preferences: PlayerMusicPreferences,
): readonly MusicTrackSpec[] {
  const baseTracks = pool === 'chilling' ? CHILLING_TRACKS : BATTLE_TRACKS;
  const excluded = new Set(preferences[pool].excludedTrackIds);
  const enabledTracks = baseTracks.filter((track) => !excluded.has(track.id));
  const poolSafe = enabledTracks.length > 0 ? enabledTracks : baseTracks;

  if (pool === 'chilling' && preferences.chillingFocus !== 'all') {
    const focused = poolSafe.filter((track) => track.energyTier === preferences.chillingFocus);
    if (focused.length > 0) {
      return focused;
    }
  }
  return poolSafe;
}

export function applyPoolPlayMode(
  track: MusicTrackSpec,
  playMode: MusicPoolPlayMode,
): MusicTrackSpec {
  const endBehavior: MusicEndBehavior = playMode === 'repeat' ? 'repeat' : 'advance';
  if (track.endBehavior === endBehavior && track.loop === (endBehavior === 'repeat')) {
    return track;
  }
  return { ...track, endBehavior, loop: endBehavior === 'repeat' };
}

function orderQueueWithShuffle(
  queue: readonly MusicTrackSpec[],
  playMode: MusicPoolPlayMode,
): readonly MusicTrackSpec[] {
  if (playMode !== 'shuffle' || queue.length <= 2) {
    return queue;
  }
  const [anchor, ...rest] = queue;
  if (!anchor) {
    return queue;
  }
  const mixed: MusicTrackSpec[] = [anchor];
  const step = Math.max(3, Math.floor(rest.length / 2) + 1);
  const visited = new Set<number>();
  for (let i = 0; i < rest.length; i += 1) {
    let idx = (i * step) % rest.length;
    while (visited.has(idx)) {
      idx = (idx + 1) % rest.length;
    }
    visited.add(idx);
    const candidate = rest[idx];
    if (candidate) {
      mixed.push(candidate);
    }
  }
  return mixed;
}

export function buildOrderedPoolQueue(params: {
  readonly anchorTrackId: MusicTrackId | null;
  readonly allowedTracks: readonly MusicTrackSpec[];
  readonly preferredOrderIds?: readonly MusicTrackId[];
  readonly playMode: MusicPoolPlayMode;
}): readonly MusicTrackSpec[] {
  const byId = new Map(params.allowedTracks.map((track) => [track.id, track]));
  const ordered: MusicTrackSpec[] = [];
  const added = new Set<MusicTrackId>();

  const pushIfAllowed = (track: MusicTrackSpec | undefined) => {
    if (track && byId.has(track.id) && !added.has(track.id)) {
      added.add(track.id);
      ordered.push(track);
    }
  };

  if (params.anchorTrackId) {
    pushIfAllowed(byId.get(params.anchorTrackId));
  }
  for (const preferredId of params.preferredOrderIds ?? []) {
    pushIfAllowed(byId.get(preferredId));
  }
  const anchorPos = params.anchorTrackId
    ? params.allowedTracks.findIndex((track) => track.id === params.anchorTrackId)
    : -1;
  const rotatedTracks =
    anchorPos >= 0
      ? [...params.allowedTracks.slice(anchorPos + 1), ...params.allowedTracks.slice(0, anchorPos)]
      : params.allowedTracks;
  for (const track of rotatedTracks) {
    pushIfAllowed(track);
  }
  return orderQueueWithShuffle(ordered, params.playMode);
}
