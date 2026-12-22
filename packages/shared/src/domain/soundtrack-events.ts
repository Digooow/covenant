import type {
  GameAudioEvent,
  GameMusicState,
  GameScreenContext,
  WorldTimeOfDay,
} from '../schemas/audio.schemas';
import type { WorldTickerPublicEvent } from '../schemas/events.schemas';
import { INITIAL_GAME_MUSIC_STATE } from './soundtrack-catalog';
import { CITY_MUSIC_MAP, resolveOriginRegionId } from './soundtrack-scenarios';

export type CombatPlaylistKind = 'war' | 'pvp' | 'pve';

export function resolveCombatPlaylistKind(state: GameMusicState): CombatPlaylistKind | null {
  if (state.screen === 'title') {
    return null;
  }
  if (state.warActive || state.combatState === 'guild-war') {
    return 'war';
  }
  if (
    state.underAttackByPlayer ||
    state.combatState === 'pvp-under-attack' ||
    state.combatState === 'pvp-engaged'
  ) {
    return 'pvp';
  }
  if (state.combatState === 'pve' || state.screen === 'combat') {
    return 'pve';
  }
  return null;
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
      return {
        ...state,
        screen: event.screen,
        combatState: 'none',
        underAttackByPlayer: false,
        ambientActivity: 'none',
        ambientTrackIndex: 0,
      };
    }
    return { ...state, screen: event.screen, ambientTrackIndex: 0 };
  },
  'origin.previewed': (state, event) => ({
    ...state,
    originPreviewKey: event.originKey,
    regionId: resolveOriginRegionId(event.originKey),
    cityId: null,
    ambientActivity: 'none',
    ambientTrackIndex: 0,
  }),
  'world.entered': (state, event) => ({
    ...state,
    screen: 'world',
    regionId: event.regionId,
    cityId: event.cityId ?? null,
    timeOfDay: event.timeOfDay ?? state.timeOfDay,
    inSubterraneanLayer: event.inSubterraneanLayer ?? false,
    ambientActivity: 'none',
    combatState: 'none',
    underAttackByPlayer: false,
    ambientTrackIndex: 0,
  }),
  'region.entered': (state, event) => ({
    ...state,
    regionId: event.regionId,
    cityId: null,
    inSubterraneanLayer: event.regionId === 'subsolo-cavernas',
    ambientActivity: 'none',
    ambientTrackIndex: 0,
  }),
  'city.entered': (state, event) => ({
    ...state,
    cityId: event.cityId,
    regionId: CITY_MUSIC_MAP[event.cityId].regionId,
    inSubterraneanLayer: false,
    ambientActivity: 'none',
    ambientTrackIndex: 0,
  }),
  'city.exited': (state) => ({
    ...state,
    cityId: null,
    ambientActivity: 'none',
    ambientTrackIndex: 0,
  }),
  'time.changed': (state, event) => ({
    ...state,
    timeOfDay: event.timeOfDay,
    ambientTrackIndex: 0,
  }),
  'layer.changed': (state, event) => ({
    ...state,
    inSubterraneanLayer: event.inSubterraneanLayer,
    cityId: event.inSubterraneanLayer ? null : state.cityId,
    ambientTrackIndex: 0,
  }),
  'activity.changed': (state, event) => ({
    ...state,
    ambientActivity: event.activity,
    ambientTrackIndex: 0,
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
  'track.ended': (state) => {
    if (resolveCombatPlaylistKind(state) === null) {
      return {
        ...state,
        ambientTrackIndex: state.ambientTrackIndex + 1,
      };
    }
    return {
      ...state,
      combatTrackIndex: state.combatTrackIndex + 1,
    };
  },
  'state.reset': () => INITIAL_GAME_MUSIC_STATE,
};

export function applyGameAudioEvent(state: GameMusicState, event: GameAudioEvent): GameMusicState {
  const handler = AUDIO_EVENT_HANDLERS[event.type] as EventApplier<typeof event.type>;
  const nextState = handler(state, event);
  if (event.type === 'track.ended') {
    return nextState;
  }
  const previousKind = resolveCombatPlaylistKind(state);
  const nextKind = resolveCombatPlaylistKind(nextState);
  if (previousKind !== nextKind && nextState.combatTrackIndex !== 0) {
    return { ...nextState, combatTrackIndex: 0 };
  }
  return nextState;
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

export function mapWorldTickerToAudioEvents(
  event: WorldTickerPublicEvent,
): readonly GameAudioEvent[] {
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
