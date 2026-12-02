import type {
  GameAudioEvent,
  GameMusicState,
  GameScreenContext,
  MusicTrackId,
  WorldTimeOfDay,
} from '../schemas/audio.schemas';
import type { WorldTickerEvent } from '../schemas/events.schemas';
import {
  CITY_MUSIC_MAP,
  INITIAL_GAME_MUSIC_STATE,
  MUSIC_TRACK_MAP,
  type MusicTrackSpec,
  REGION_MUSIC_MAP,
  type RegionMusicProfile,
  resolveOriginRegionId,
} from './soundtrack-catalog';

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

function resolveAmbientWorldResolution(state: GameMusicState): MusicResolution {
  if (state.inSubterraneanLayer || state.regionId === 'subsolo-cavernas') {
    return buildResolution(
      'fallen-flute',
      40,
      'Camada subterrânea / cavernas (z < 0)',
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

function resolveCombatOrScreenResolution(state: GameMusicState): MusicResolution | null {
  if (state.screen === 'title') {
    return buildResolution('title-theme', 95, 'Tela inicial do jogo', 'Tela Inicial');
  }
  if (state.warActive || state.combatState === 'guild-war') {
    const zoneSuffix = state.activeWarZone ? ` (${state.activeWarZone})` : '';
    return buildResolution(
      'iron-crown-vow',
      100,
      `Guerra ativa${zoneSuffix}`,
      `Guerra${zoneSuffix}`,
    );
  }
  if (state.underAttackByPlayer || state.combatState === 'pvp-under-attack') {
    const attacker = state.lastAttackerName ? ` por ${state.lastAttackerName}` : '';
    return buildResolution(
      'blade-threshold',
      90,
      `Sob ataque de jogador${attacker}`,
      'Sob Ataque PvP',
    );
  }
  if (state.combatState === 'pvp-engaged') {
    return buildResolution('blade-threshold', 80, 'Combate PvP iniciado', 'Combate PvP');
  }
  if (state.combatState === 'pve' || state.screen === 'combat') {
    return buildResolution('blade-threshold', 70, 'Arena & Combate Tático', 'Arena & Combate');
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

type EventApplier<K extends GameAudioEvent['type']> = (
  state: GameMusicState,
  event: Extract<GameAudioEvent, { readonly type: K }>,
) => GameMusicState;

const AUDIO_EVENT_HANDLERS: { readonly [K in GameAudioEvent['type']]: EventApplier<K> } = {
  'screen.changed': (state, event) => {
    if (event.screen === 'title') {
      return {
        ...state,
        ...INITIAL_GAME_MUSIC_STATE,
        regionId: state.regionId,
        timeOfDay: state.timeOfDay,
      };
    }
    if (event.screen === 'hub' || event.screen === 'devkit') {
      return { ...state, screen: event.screen, combatState: 'none', underAttackByPlayer: false };
    }
    return { ...state, screen: event.screen };
  },
  'origin.previewed': (state, event) => ({
    ...state,
    originPreviewKey: event.originKey,
    regionId: resolveOriginRegionId(event.originKey),
    cityId: null,
  }),
  'world.entered': (state, event) => ({
    ...state,
    screen: 'world',
    regionId: event.regionId,
    cityId: event.cityId ?? null,
    timeOfDay: event.timeOfDay ?? state.timeOfDay,
    inSubterraneanLayer: event.inSubterraneanLayer ?? false,
    combatState: 'none',
    underAttackByPlayer: false,
  }),
  'region.entered': (state, event) => ({
    ...state,
    regionId: event.regionId,
    cityId: null,
    inSubterraneanLayer: event.regionId === 'subsolo-cavernas',
  }),
  'city.entered': (state, event) => ({
    ...state,
    cityId: event.cityId,
    regionId: CITY_MUSIC_MAP[event.cityId].regionId,
    inSubterraneanLayer: false,
  }),
  'city.exited': (state) => ({ ...state, cityId: null }),
  'time.changed': (state, event) => ({ ...state, timeOfDay: event.timeOfDay }),
  'layer.changed': (state, event) => ({
    ...state,
    inSubterraneanLayer: event.inSubterraneanLayer,
    cityId: event.inSubterraneanLayer ? null : state.cityId,
  }),
  'combat.pve.started': (state) => ({
    ...state,
    combatState: state.combatState === 'none' ? 'pve' : state.combatState,
  }),
  'combat.ended': (state) => ({
    ...state,
    combatState: 'none',
    underAttackByPlayer: false,
    lastAttackerName: null,
  }),
  'pvp.entered': (state) => ({
    ...state,
    combatState: state.underAttackByPlayer ? 'pvp-under-attack' : 'pvp-engaged',
  }),
  'pvp.exited': (state) => ({
    ...state,
    combatState: 'none',
    underAttackByPlayer: false,
    lastAttackerName: null,
  }),
  'player.attacked': (state, event) => ({
    ...state,
    combatState: 'pvp-under-attack',
    underAttackByPlayer: true,
    lastAttackerName: event.attackerName ?? state.lastAttackerName,
  }),
  'war.started': (state, event) => ({
    ...state,
    warActive: true,
    activeWarZone: event.zoneName ?? state.activeWarZone,
  }),
  'war.ended': (state) => ({
    ...state,
    warActive: false,
    activeWarZone: null,
    combatState: state.combatState === 'guild-war' ? 'none' : state.combatState,
  }),
  'state.reset': () => INITIAL_GAME_MUSIC_STATE,
};

export function applyGameAudioEvent(state: GameMusicState, event: GameAudioEvent): GameMusicState {
  const handler = AUDIO_EVENT_HANDLERS[event.type] as EventApplier<typeof event.type>;
  return handler(state, event);
}

export function mapRouteUrlToScreenContext(url: string): GameScreenContext {
  const cleanUrl = (url.split('?')[0] ?? '/').split('#')[0] ?? '/';
  if (cleanUrl === '' || cleanUrl === '/') {
    return 'title';
  }
  if (cleanUrl.startsWith('/personagem')) {
    return 'character-studio';
  }
  if (cleanUrl.startsWith('/devkit')) {
    return 'devkit';
  }
  if (cleanUrl.startsWith('/mundo')) {
    return 'world';
  }
  if (cleanUrl.startsWith('/combate')) {
    return 'combat';
  }
  return 'hub';
}

export function mapWorldTickerToAudioEvents(event: WorldTickerEvent): readonly GameAudioEvent[] {
  switch (event.eventType) {
    case 'world.war.started':
      return [{ type: 'war.started', zoneName: event.summary }];
    case 'world.war.ended':
      return [{ type: 'war.ended' }];
    case 'pvp.attacked':
      return [{ type: 'player.attacked', attackerName: event.username }];
    case 'pvp.engaged':
      return [{ type: 'pvp.entered' }];
    case 'pvp.ended':
      return [{ type: 'pvp.exited' }];
    case 'world.time.changed': {
      const lowered = event.summary.toLowerCase();
      const timeOfDay: WorldTimeOfDay = lowered.includes('noite') ? 'night' : 'day';
      return [{ type: 'time.changed', timeOfDay }];
    }
    default:
      return [];
  }
}
