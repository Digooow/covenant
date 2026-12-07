import {
  AMBIENT_MUSIC_ACTIVITY_LABELS,
  type GameMusicState,
  type MusicPool,
  type MusicTrackId,
  type WorldTimeOfDay,
} from '../schemas/audio.schemas';
import {
  AMBIENT_ACTIVITY_TRACKS,
  MUSIC_TRACK_MAP,
  type MusicTrackSpec,
  PVE_COMBAT_PLAYLIST,
  PVP_COMBAT_PLAYLIST,
  WAR_COMBAT_PLAYLIST,
} from './soundtrack-catalog';
import { resolveCombatPlaylistKind } from './soundtrack-events';
import {
  CITY_MUSIC_MAP,
  REGION_MUSIC_MAP,
  type RegionMusicProfile,
  resolveOriginRegionId,
} from './soundtrack-scenarios';

export {
  applyGameAudioEvent,
  mapRouteUrlToScreenContext,
  mapWorldTickerToAudioEvents,
} from './soundtrack-events';

export interface MusicResolution {
  readonly track: MusicTrackSpec;
  readonly priority: number;
  readonly reason: string;
  readonly contextLabel: string;
}

export function isNightPhase(timeOfDay: WorldTimeOfDay): boolean {
  return timeOfDay === 'night' || timeOfDay === 'dusk';
}

function buildResolution(
  trackId: MusicTrackId,
  priority: number,
  reason: string,
  contextLabel: string,
): MusicResolution {
  return {
    track: MUSIC_TRACK_MAP[trackId],
    priority,
    reason,
    contextLabel,
  };
}

function resolveRegionTrackId(region: RegionMusicProfile, timeOfDay: WorldTimeOfDay): MusicTrackId {
  if (isNightPhase(timeOfDay)) {
    return region.nightTrackId;
  }
  return timeOfDay === 'dawn' ? region.dawnTrackId : region.dayTrackId;
}

export function resolveActiveMusicPool(state: GameMusicState): MusicPool {
  return resolveCombatPlaylistKind(state) !== null ? 'battle' : 'chilling';
}

function resolveAmbientWorldResolution(state: GameMusicState): MusicResolution {
  if (state.ambientActivity !== 'none') {
    const trackId = AMBIENT_ACTIVITY_TRACKS[state.ambientActivity];
    const activityLabel = AMBIENT_MUSIC_ACTIVITY_LABELS[state.ambientActivity];
    return buildResolution(trackId, 35, `Evento: ${activityLabel}`, activityLabel);
  }
  if (state.inSubterraneanLayer || state.regionId === 'subsolo-cavernas') {
    const underworldRegion = REGION_MUSIC_MAP['subsolo-cavernas'];
    const trackId = resolveRegionTrackId(underworldRegion, state.timeOfDay);
    return buildResolution(
      trackId,
      40,
      'Camada subterrânea / cavernas / subsolo (z < 0)',
      'Subsolo · Cavernas',
    );
  }
  const night = isNightPhase(state.timeOfDay);
  const phaseLabel = night ? 'Noite' : 'Dia';

  if (state.cityId) {
    const city = CITY_MUSIC_MAP[state.cityId];
    const trackId = night ? city.nightTrackId : city.dayTrackId;
    return buildResolution(
      trackId,
      30,
      `Cidade: ${city.label} (${phaseLabel})`,
      `${city.label} · ${phaseLabel}`,
    );
  }

  const region = REGION_MUSIC_MAP[state.regionId];
  const trackId = resolveRegionTrackId(region, state.timeOfDay);
  return buildResolution(
    trackId,
    20,
    `Região: ${region.label} (${phaseLabel})`,
    `${region.label} · ${phaseLabel}`,
  );
}

function buildPlaylistResolution(params: {
  readonly playlist: readonly MusicTrackId[];
  readonly combatTrackIndex: number;
  readonly priority: number;
  readonly baseReason: string;
  readonly contextLabel: string;
}): MusicResolution {
  const safeIndex =
    ((params.combatTrackIndex % params.playlist.length) + params.playlist.length) %
    params.playlist.length;
  const trackId = params.playlist[safeIndex] ?? params.playlist[0] ?? 'gods-complain';
  return buildResolution(
    trackId,
    params.priority,
    `${params.baseReason} · faixa ${safeIndex + 1}/${params.playlist.length}`,
    params.contextLabel,
  );
}

function resolveCombatOrScreenResolution(state: GameMusicState): MusicResolution | null {
  if (state.screen === 'title') {
    return buildResolution('title-theme', 95, 'Tela inicial do jogo', 'Tela Inicial');
  }
  if (state.warActive || state.combatState === 'guild-war') {
    const zoneSuffix = state.activeWarZone ? ` (${state.activeWarZone})` : '';
    return buildPlaylistResolution({
      playlist: WAR_COMBAT_PLAYLIST,
      combatTrackIndex: state.combatTrackIndex,
      priority: 100,
      baseReason: `Guerra ativa${zoneSuffix}`,
      contextLabel: `Guerra${zoneSuffix}`,
    });
  }
  if (state.underAttackByPlayer || state.combatState === 'pvp-under-attack') {
    const attacker = state.lastAttackerName ? ` por ${state.lastAttackerName}` : '';
    return buildPlaylistResolution({
      playlist: PVP_COMBAT_PLAYLIST,
      combatTrackIndex: state.combatTrackIndex,
      priority: 90,
      baseReason: `Sob ataque de jogador${attacker}`,
      contextLabel: 'Sob Ataque PvP',
    });
  }
  if (state.combatState === 'pvp-engaged') {
    return buildPlaylistResolution({
      playlist: PVP_COMBAT_PLAYLIST,
      combatTrackIndex: state.combatTrackIndex,
      priority: 80,
      baseReason: 'Combate PvP iniciado',
      contextLabel: 'Combate PvP',
    });
  }
  if (state.combatState === 'pve' || state.screen === 'combat') {
    return buildPlaylistResolution({
      playlist: PVE_COMBAT_PLAYLIST,
      combatTrackIndex: state.combatTrackIndex,
      priority: 70,
      baseReason: 'Arena & Combate Tático',
      contextLabel: 'Arena & Combate',
    });
  }
  return null;
}

export function resolveActiveMusicResolution(state: GameMusicState): MusicResolution {
  const combatOrTitle = resolveCombatOrScreenResolution(state);
  if (combatOrTitle) {
    return combatOrTitle;
  }
  if (state.screen === 'hub' || state.screen === 'devkit') {
    const label = state.screen === 'devkit' ? 'Assistente Devkit' : 'Portal Inicial';
    return buildResolution('hub-ascent', 50, `Navegação em ${label}`, label);
  }
  if (state.screen === 'character-studio') {
    if (state.originPreviewKey) {
      const originRegion = REGION_MUSIC_MAP[resolveOriginRegionId(state.originPreviewKey)];
      const trackId = resolveRegionTrackId(originRegion, state.timeOfDay);
      return buildResolution(
        trackId,
        45,
        `Prévia da origem: ${originRegion.label}`,
        `Estúdio · ${originRegion.label}`,
      );
    }
    return buildResolution('hub-ascent', 45, 'Estúdio de Personagem', 'Estúdio 3D');
  }
  return resolveAmbientWorldResolution(state);
}
