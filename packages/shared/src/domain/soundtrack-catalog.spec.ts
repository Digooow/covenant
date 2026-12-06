import { describe, expect, it } from 'vitest';
import { GameAudioEventSchema } from '../schemas/audio.schemas';
import {
  applyGameAudioEvent,
  mapRouteUrlToScreenContext,
  mapWorldTickerToAudioEvents,
  resolveActiveMusicResolution,
} from './soundtrack-director';
import {
  CITY_MUSIC_CATALOG,
  INITIAL_GAME_MUSIC_STATE,
  MUSIC_TRACKS,
  PVE_COMBAT_PLAYLIST,
  PVP_COMBAT_PLAYLIST,
  REGION_MUSIC_CATALOG,
  WAR_COMBAT_PLAYLIST,
} from './soundtrack-catalog';

describe('soundtrack catalog & adaptive music resolver', () => {
  it('registers all 39 curated Covenant tracks and validates audio event schemas', () => {
    expect(MUSIC_TRACKS).toHaveLength(39);
    expect(new Set(MUSIC_TRACKS.map((track) => track.assetPath)).size).toBe(39);
    for (const track of MUSIC_TRACKS) {
      expect(track.assetPath.startsWith('/assets/game/audio/mus_')).toBe(true);
      expect(track.assetPath.endsWith('.mp3')).toBe(true);
      expect(track.gain).toBeGreaterThan(0);
      expect(track.gain).toBeLessThanOrEqual(1);
    }
    expect(REGION_MUSIC_CATALOG).toHaveLength(5);
    expect(CITY_MUSIC_CATALOG).toHaveLength(4);

    expect(
      GameAudioEventSchema.safeParse({ type: 'city.entered', cityId: 'porto-alvor' }).success,
    ).toBe(true);
    expect(
      GameAudioEventSchema.safeParse({ type: 'city.entered', cityId: 'unknown-city' }).success,
    ).toBe(false);
  });

  it('switches themes across title screen, hub, character studio origins, and world routes', () => {
    expect(resolveActiveMusicResolution(INITIAL_GAME_MUSIC_STATE).track.id).toBe('title-theme');
    expect(mapRouteUrlToScreenContext('/personagem?tab=create')).toBe('character-studio');
    expect(mapRouteUrlToScreenContext('/mundo')).toBe('world');
    expect(mapRouteUrlToScreenContext('/combate')).toBe('combat');

    let state = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'screen.changed',
      screen: 'hub',
    });
    expect(resolveActiveMusicResolution(state).track.id).toBe('hub-ascent');

    state = applyGameAudioEvent(state, { type: 'screen.changed', screen: 'character-studio' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('hub-ascent');

    state = applyGameAudioEvent(state, { type: 'origin.previewed', originKey: 'settler' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('meadow-morning');

    state = applyGameAudioEvent(state, { type: 'origin.previewed', originKey: 'harbor' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('rising-sun-oaths');
  });

  it('adapts music per region, per city, and per day/night/subterranean cycles', () => {
    let state = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'world.entered',
      regionId: 'planicie-dos-marcos',
      timeOfDay: 'day',
    });
    expect(resolveActiveMusicResolution(state).track.id).toBe('meadow-morning');

    state = applyGameAudioEvent(state, { type: 'time.changed', timeOfDay: 'night' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('kingdom-silent-vigil');

    state = applyGameAudioEvent(state, { type: 'time.changed', timeOfDay: 'day' });
    state = applyGameAudioEvent(state, { type: 'city.entered', cityId: 'porto-alvor' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('city-orchard-bells');

    state = applyGameAudioEvent(state, { type: 'city.entered', cityId: 'cidadela-costeira' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('cobblestone-mornings');

    state = applyGameAudioEvent(state, { type: 'time.changed', timeOfDay: 'night' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('kingdom-silent-vigil');

    state = applyGameAudioEvent(state, { type: 'city.entered', cityId: 'porto-alvor' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('merchants-midnight-shelf');

    state = applyGameAudioEvent(state, { type: 'city.entered', cityId: 'cidadela-do-pacto' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('fallen-flute');

    state = applyGameAudioEvent(state, { type: 'city.exited' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('fallen-flute');

    state = applyGameAudioEvent(state, { type: 'time.changed', timeOfDay: 'day' });
    state = applyGameAudioEvent(state, { type: 'layer.changed', inSubterraneanLayer: true });
    expect(resolveActiveMusicResolution(state).track.id).toBe('decree-of-stone');
    state = applyGameAudioEvent(state, { type: 'time.changed', timeOfDay: 'night' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('claim-the-throne');
  });

  it('enforces priority hierarchy for PvP, player attack, and guild war, restoring ambient afterward', () => {
    let state = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'world.entered',
      regionId: 'enseada-da-brisa',
      cityId: 'porto-alvor',
      timeOfDay: 'day',
    });
    expect(resolveActiveMusicResolution(state).track.id).toBe('city-orchard-bells');

    state = applyGameAudioEvent(state, { type: 'pvp.entered' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('gods-complain');

    state = applyGameAudioEvent(state, { type: 'player.attacked', attackerName: 'Vesper' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('gods-complain');
    expect(resolveActiveMusicResolution(state).reason).toContain('Vesper');

    state = applyGameAudioEvent(state, { type: 'war.started', zoneName: 'Porto Alvor' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('iron-crown-vow');

    state = applyGameAudioEvent(state, { type: 'pvp.exited' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('iron-crown-vow');

    state = applyGameAudioEvent(state, { type: 'war.ended' });
    expect(resolveActiveMusicResolution(state).track.id).toBe('city-orchard-bells');
  });

  it('maps live WorldTickerEvent payloads to audio events', () => {
    const warEvents = mapWorldTickerToAudioEvents({
      eventId: '550e8400-e29b-41d4-a716-446655440001',
      eventType: 'world.war.started',
      accountId: '550e8400-e29b-41d4-a716-446655440000',
      username: 'Comandante',
      summary: 'Cerco iniciado em Porto Alvor',
      occurredAt: new Date().toISOString(),
      traceId: null,
    });
    expect(warEvents).toEqual([{ type: 'war.started', zoneName: 'Cerco iniciado em Porto Alvor' }]);

    const nightEvents = mapWorldTickerToAudioEvents({
      eventId: '550e8400-e29b-41d4-a716-446655440002',
      eventType: 'world.time.changed',
      accountId: '550e8400-e29b-41d4-a716-446655440000',
      username: 'Sistema',
      summary: 'A noite caiu sobre o Vale de Aurel.',
      occurredAt: new Date().toISOString(),
      traceId: null,
    });
    expect(nightEvents).toEqual([{ type: 'time.changed', timeOfDay: 'night' }]);
  });

  it('configures repeat (loop) for maps, regions, cities, and screens, and advance (non-loop) for PvP/combat/war playlists', () => {
    const ambientCategories = new Set([
      'screen',
      'hub',
      'region',
      'city',
      'night',
      'underworld',
      'craft',
      'tavern',
    ]);
    const combatTracks = MUSIC_TRACKS.filter(
      (track) => track.category === 'pvp' || track.category === 'war',
    );
    const ambientTracks = MUSIC_TRACKS.filter((track) => ambientCategories.has(track.category));

    expect(ambientTracks.length + combatTracks.length).toBe(MUSIC_TRACKS.length);
    for (const track of ambientTracks) {
      expect(track.endBehavior).toBe('repeat');
      expect(track.loop).toBe(true);
    }
    for (const track of combatTracks) {
      expect(track.endBehavior).toBe('advance');
      expect(track.loop).toBe(false);
    }

    const warIds = MUSIC_TRACKS.filter((track) => track.category === 'war').map((t) => t.id);
    const pvpIds = MUSIC_TRACKS.filter((track) => track.category === 'pvp').map((t) => t.id);
    expect(new Set(WAR_COMBAT_PLAYLIST)).toEqual(new Set(warIds));
    expect(WAR_COMBAT_PLAYLIST).toHaveLength(warIds.length);
    expect(new Set(PVP_COMBAT_PLAYLIST)).toEqual(new Set(pvpIds));
    expect(PVP_COMBAT_PLAYLIST).toHaveLength(pvpIds.length);
    expect(new Set(PVE_COMBAT_PLAYLIST)).toEqual(new Set(pvpIds));
    expect(PVE_COMBAT_PLAYLIST).toHaveLength(pvpIds.length);
  });

  it('does not switch ambient screen/region/city music on track.ended, but advances through PvP, PvE, and War tracks', () => {
    let ambientState = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'world.entered',
      regionId: 'planicie-dos-marcos',
      cityId: 'porto-alvor',
      timeOfDay: 'day',
    });
    expect(resolveActiveMusicResolution(ambientState).track.id).toBe('city-orchard-bells');
    ambientState = applyGameAudioEvent(ambientState, { type: 'track.ended' });
    expect(resolveActiveMusicResolution(ambientState).track.id).toBe('city-orchard-bells');
    expect(ambientState.combatTrackIndex).toBe(0);

    let pvpState = applyGameAudioEvent(ambientState, { type: 'pvp.entered' });
    expect(resolveActiveMusicResolution(pvpState).track.id).toBe('gods-complain');
    pvpState = applyGameAudioEvent(pvpState, { type: 'track.ended' });
    expect(resolveActiveMusicResolution(pvpState).track.id).toBe('covenant-reigns');
    pvpState = applyGameAudioEvent(pvpState, { type: 'player.attacked', attackerName: 'Vesper' });
    expect(resolveActiveMusicResolution(pvpState).track.id).toBe('covenant-reigns');
    pvpState = applyGameAudioEvent(pvpState, { type: 'track.ended' });
    expect(resolveActiveMusicResolution(pvpState).track.id).toBe('gods-complain');

    let warState = applyGameAudioEvent(pvpState, { type: 'war.started', zoneName: 'Porto Alvor' });
    const observedWarOrder: string[] = [resolveActiveMusicResolution(warState).track.id];
    for (let step = 1; step < WAR_COMBAT_PLAYLIST.length; step += 1) {
      warState = applyGameAudioEvent(warState, { type: 'track.ended' });
      observedWarOrder.push(resolveActiveMusicResolution(warState).track.id);
    }
    expect(observedWarOrder).toEqual(WAR_COMBAT_PLAYLIST);
    warState = applyGameAudioEvent(warState, { type: 'time.changed', timeOfDay: 'night' });
    expect(resolveActiveMusicResolution(warState).track.id).toBe(WAR_COMBAT_PLAYLIST.at(-1));
    warState = applyGameAudioEvent(warState, { type: 'track.ended' });
    expect(resolveActiveMusicResolution(warState).track.id).toBe('iron-crown-vow');

    warState = applyGameAudioEvent(warState, { type: 'war.ended' });
    expect(warState.combatTrackIndex).toBe(0);
    expect(resolveActiveMusicResolution(warState).track.id).toBe('gods-complain');
  });
});
