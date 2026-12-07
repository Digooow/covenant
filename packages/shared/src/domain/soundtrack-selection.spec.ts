import { describe, expect, it } from 'vitest';
import { DEFAULT_MUSIC_END_BEHAVIOR, MUSIC_SELECTION_ADAPTIVE } from '../schemas/audio.schemas';
import {
  BATTLE_TRACKS,
  CHILLING_TRACKS,
  DEFAULT_PLAYER_MUSIC_PREFERENCES,
  INITIAL_GAME_MUSIC_STATE,
  MUSIC_TRACKS,
  MUSIC_TRACK_MAP,
} from './soundtrack-catalog';
import { applyGameAudioEvent } from './soundtrack-director';
import {
  MUSIC_TRACK_GROUPS,
  MUSIC_TRACK_OPTGROUPS,
  parseMusicEndBehavior,
  parseMusicSelection,
  parsePlayerMusicPreferences,
  resolveAllowedTracksForPool,
  resolveNextMusicSelection,
  resolvePlayableMusicResolution,
  setPoolPinnedTrack,
  setTrackAllowedInPool,
} from './soundtrack-selection';

describe('seleção manual e player personalizado de trilha sonora', () => {
  it('agrupa todas as faixas por categoria e subcategoria sem misturar Chilling e Batalha', () => {
    const groupedIds = MUSIC_TRACK_GROUPS.flatMap((group) => group.tracks.map((track) => track.id));
    expect(groupedIds).toHaveLength(MUSIC_TRACKS.length);
    expect(MUSIC_TRACK_GROUPS.map((group) => group.category)).toContain('lofi');
    expect(MUSIC_TRACK_GROUPS.map((group) => group.category)).toContain('underworld');
    expect(MUSIC_TRACK_GROUPS.map((group) => group.category)).toContain('craft');
    expect(MUSIC_TRACK_GROUPS.every((group) => group.subcategories.length > 0)).toBe(true);
    expect(
      MUSIC_TRACK_GROUPS.every((group) => group.tracks.every((t) => t.pool === group.pool)),
    ).toBe(true);

    const optgroupIds = MUSIC_TRACK_OPTGROUPS.flatMap((group) =>
      group.tracks.map((track) => track.id),
    );
    expect(optgroupIds).toHaveLength(MUSIC_TRACKS.length);
  });

  it('valida a seleção persistida e volta ao modo adaptativo quando inválida', () => {
    expect(parseMusicSelection('gods-complain')).toBe('gods-complain');
    expect(parseMusicSelection(MUSIC_SELECTION_ADAPTIVE)).toBe(MUSIC_SELECTION_ADAPTIVE);
    expect(parseMusicSelection('faixa-inexistente')).toBe(MUSIC_SELECTION_ADAPTIVE);
    expect(parseMusicSelection(null)).toBe(MUSIC_SELECTION_ADAPTIVE);
  });

  it('a escolha manual substitui a trilha ambiente, mas PvP e guerra ainda interrompem', () => {
    let state = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'world.entered',
      regionId: 'planicie-dos-marcos',
    });
    expect(resolvePlayableMusicResolution(state, MUSIC_SELECTION_ADAPTIVE).track.id).toBe(
      'meadow-morning',
    );

    const manual = resolvePlayableMusicResolution(state, 'sabado-de-zoeira');
    expect(manual.track.id).toBe('sabado-de-zoeira');
    expect(manual.track.loop).toBe(true);
    expect(manual.contextLabel).toBe('Seleção manual');

    const manualWarOutsideWar = resolvePlayableMusicResolution(state, 'claim-the-crown');
    expect(manualWarOutsideWar.track.id).toBe('claim-the-crown');
    expect(manualWarOutsideWar.track.loop).toBe(true);
    expect(manualWarOutsideWar.track.endBehavior).toBe('repeat');

    expect(resolvePlayableMusicResolution(INITIAL_GAME_MUSIC_STATE, 'gods-complain').track.id).toBe(
      'gods-complain',
    );

    state = applyGameAudioEvent(state, { type: 'war.started', zoneName: 'Porto Alvor' });
    const warResolution = resolvePlayableMusicResolution(state, 'sabado-de-zoeira');
    expect(warResolution.track.id).toBe('iron-crown-vow');
    expect(warResolution.track.loop).toBe(false);
    expect(warResolution.track.endBehavior).toBe('advance');

    state = applyGameAudioEvent(state, { type: 'war.ended' });
    state = applyGameAudioEvent(state, { type: 'screen.changed', screen: 'combat' });
    const combatResolution = resolvePlayableMusicResolution(state, 'sabado-de-zoeira');
    expect(combatResolution.track.id).toBe('covenant-reigns');
    expect(combatResolution.track.loop).toBe(false);
  });

  it('mantém separação estrita: avança apenas dentro do mesmo pool sem cruzar Chilling e Batalha', () => {
    expect(resolveNextMusicSelection(MUSIC_SELECTION_ADAPTIVE, 'title-theme')).toBe('hub-ascent');
    expect(resolveNextMusicSelection('hub-ascent', 'title-theme')).toBe('meadow-morning');
    const lastChillingId = CHILLING_TRACKS.at(-1)?.id ?? 'title-theme';
    const wrappedChilling = resolveNextMusicSelection(lastChillingId, 'title-theme');
    expect(MUSIC_TRACK_MAP[wrappedChilling as keyof typeof MUSIC_TRACK_MAP].pool).toBe('chilling');

    const nextBattle = resolveNextMusicSelection('gods-complain', 'gods-complain');
    expect(nextBattle).toBe('covenant-reigns');
    const lastBattleId = BATTLE_TRACKS.at(-1)?.id ?? 'gods-complain';
    const wrappedBattle = resolveNextMusicSelection(lastBattleId, lastBattleId);
    expect(MUSIC_TRACK_MAP[wrappedBattle as keyof typeof MUSIC_TRACK_MAP].pool).toBe('battle');
  });

  it('rejeita faixas de Batalha no pool Chilling e vice-versa, inclusive ao sanitizar dados salvos', () => {
    const crossChill = setPoolPinnedTrack(
      DEFAULT_PLAYER_MUSIC_PREFERENCES,
      'chilling',
      'gods-complain',
    );
    expect(crossChill.ok).toBe(false);
    expect(crossChill.reason).toBe('cross-pool-rejected');

    const crossBattle = setPoolPinnedTrack(
      DEFAULT_PLAYER_MUSIC_PREFERENCES,
      'battle',
      'meadow-morning',
    );
    expect(crossBattle.ok).toBe(false);
    expect(crossBattle.reason).toBe('cross-pool-rejected');

    const bladeInBattle = setPoolPinnedTrack(
      DEFAULT_PLAYER_MUSIC_PREFERENCES,
      'battle',
      'blade-threshold',
    );
    expect(bladeInBattle.ok).toBe(false);
    expect(bladeInBattle.reason).toBe('cross-pool-rejected');

    const bladeInChilling = setPoolPinnedTrack(
      DEFAULT_PLAYER_MUSIC_PREFERENCES,
      'chilling',
      'blade-threshold',
    );
    expect(bladeInChilling.ok).toBe(true);

    expect(
      setTrackAllowedInPool(
        DEFAULT_PLAYER_MUSIC_PREFERENCES,
        'chilling',
        'iron-siege-decree',
        false,
      ).ok,
    ).toBe(false);
    expect(
      setTrackAllowedInPool(DEFAULT_PLAYER_MUSIC_PREFERENCES, 'battle', 'title-theme', false).ok,
    ).toBe(false);

    const polluted = parsePlayerMusicPreferences({
      source: 'custom',
      chillingFocus: 'energetic',
      chilling: {
        playMode: 'sequential',
        excludedTrackIds: ['gods-complain', 'sabado-de-zoeira'],
        pinnedTrackId: 'iron-crown-vow',
      },
      battle: {
        playMode: 'shuffle',
        excludedTrackIds: ['title-theme', 'covenant-reigns'],
        pinnedTrackId: 'meadow-morning',
      },
    });
    expect(polluted.chilling.excludedTrackIds).toEqual(['sabado-de-zoeira']);
    expect(polluted.chilling.pinnedTrackId).toBeNull();
    expect(polluted.battle.excludedTrackIds).toEqual(['covenant-reigns']);
    expect(polluted.battle.pinnedTrackId).toBeNull();
  });

  it('substitui faixa bloqueada, gira playlist parado no mapa e volta ao mapa ao se mover', () => {
    let prefs = DEFAULT_PLAYER_MUSIC_PREFERENCES;
    prefs = setTrackAllowedInPool(prefs, 'chilling', 'city-orchard-bells', false).preferences;
    prefs = {
      ...prefs,
      chilling: { ...prefs.chilling, playMode: 'sequential' },
    };

    let worldState = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'world.entered',
      regionId: 'enseada-da-brisa',
      cityId: 'porto-alvor',
      timeOfDay: 'day',
    });

    const firstInCity = resolvePlayableMusicResolution(
      worldState,
      MUSIC_SELECTION_ADAPTIVE,
      'repeat',
      prefs,
    );
    expect(firstInCity.track.id).not.toBe('city-orchard-bells');
    expect(firstInCity.track.pool).toBe('chilling');

    worldState = applyGameAudioEvent(worldState, { type: 'track.ended' });
    const secondStationary = resolvePlayableMusicResolution(
      worldState,
      MUSIC_SELECTION_ADAPTIVE,
      'repeat',
      prefs,
    );
    expect(secondStationary.track.id).not.toBe(firstInCity.track.id);
    expect(secondStationary.track.pool).toBe('chilling');

    worldState = applyGameAudioEvent(worldState, {
      type: 'region.entered',
      regionId: 'passo-de-granito',
    });
    const movedRegion = resolvePlayableMusicResolution(
      worldState,
      MUSIC_SELECTION_ADAPTIVE,
      'repeat',
      prefs,
    );
    expect(movedRegion.track.id).toBe('iron-and-willow');

    const pinnedBattle = setPoolPinnedTrack(
      { ...prefs, source: 'custom', chillingFocus: 'energetic' },
      'battle',
      'iron-crown-vow',
    ).preferences;
    const allowedEnergetic = resolveAllowedTracksForPool('chilling', pinnedBattle);
    expect(
      allowedEnergetic.every((t) => t.pool === 'chilling' && t.energyTier === 'energetic'),
    ).toBe(true);
    const customIdle = resolvePlayableMusicResolution(
      worldState,
      MUSIC_SELECTION_ADAPTIVE,
      'repeat',
      pinnedBattle,
    );
    expect(customIdle.track.pool).toBe('chilling');
    expect(customIdle.track.energyTier).toBe('energetic');

    const inCombat = applyGameAudioEvent(worldState, { type: 'pvp.entered' });
    const customCombat = resolvePlayableMusicResolution(
      inCombat,
      MUSIC_SELECTION_ADAPTIVE,
      'repeat',
      {
        ...pinnedBattle,
        battle: { ...pinnedBattle.battle, playMode: 'repeat' },
      },
    );
    expect(customCombat.track.id).toBe('iron-crown-vow');
    expect(customCombat.track.pool).toBe('battle');
    expect(customCombat.track.endBehavior).toBe('repeat');
  });

  it('valida o modo de fim de faixa e alterna entre repetir e avançar fora de combate urgente', () => {
    expect(parseMusicEndBehavior('advance')).toBe('advance');
    expect(parseMusicEndBehavior('repeat')).toBe('repeat');
    expect(parseMusicEndBehavior('invalido')).toBe(DEFAULT_MUSIC_END_BEHAVIOR);

    const hubState = applyGameAudioEvent(INITIAL_GAME_MUSIC_STATE, {
      type: 'screen.changed',
      screen: 'hub',
    });

    const adaptiveAdvance = resolvePlayableMusicResolution(
      hubState,
      MUSIC_SELECTION_ADAPTIVE,
      'advance',
    );
    expect(adaptiveAdvance.track.id).toBe('hub-ascent');
    expect(adaptiveAdvance.track.endBehavior).toBe('advance');
    expect(adaptiveAdvance.track.loop).toBe(false);

    const manualAdvance = resolvePlayableMusicResolution(hubState, 'sabado-de-zoeira', 'advance');
    expect(manualAdvance.track.id).toBe('sabado-de-zoeira');
    expect(manualAdvance.track.endBehavior).toBe('advance');
    expect(manualAdvance.track.loop).toBe(false);

    const manualRepeat = resolvePlayableMusicResolution(hubState, 'iron-siege-decree', 'repeat');
    expect(manualRepeat.track.id).toBe('iron-siege-decree');
    expect(manualRepeat.track.endBehavior).toBe('repeat');
    expect(manualRepeat.track.loop).toBe(true);

    const pvpState = applyGameAudioEvent(hubState, { type: 'pvp.entered' });
    const urgentPvp = resolvePlayableMusicResolution(pvpState, 'sabado-de-zoeira', 'repeat');
    expect(urgentPvp.track.id).toBe('gods-complain');
    expect(urgentPvp.track.endBehavior).toBe('advance');
    expect(urgentPvp.track.loop).toBe(false);
  });
});
