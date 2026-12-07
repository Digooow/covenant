import { describe, expect, it } from 'vitest';
import { DEFAULT_MUSIC_END_BEHAVIOR, MUSIC_SELECTION_ADAPTIVE } from '../schemas/audio.schemas';
import { INITIAL_GAME_MUSIC_STATE, MUSIC_TRACKS } from './soundtrack-catalog';
import { applyGameAudioEvent } from './soundtrack-director';
import {
  MUSIC_TRACK_GROUPS,
  parseMusicEndBehavior,
  parseMusicSelection,
  resolveNextMusicSelection,
  resolvePlayableMusicResolution,
} from './soundtrack-selection';

describe('seleção manual de trilha sonora', () => {
  it('agrupa todas as faixas por categoria sem perder nenhuma', () => {
    const groupedIds = MUSIC_TRACK_GROUPS.flatMap((group) => group.tracks.map((track) => track.id));
    expect(groupedIds).toHaveLength(MUSIC_TRACKS.length);
    expect(MUSIC_TRACK_GROUPS.map((group) => group.category)).toContain('underworld');
    expect(MUSIC_TRACK_GROUPS.map((group) => group.category)).toContain('craft');
    expect(MUSIC_TRACK_GROUPS.every((group) => group.label.length > 0)).toBe(true);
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

  it('avança para a próxima faixa e dá a volta no fim do catálogo', () => {
    expect(resolveNextMusicSelection(MUSIC_SELECTION_ADAPTIVE, 'title-theme')).toBe('hub-ascent');
    expect(resolveNextMusicSelection('hub-ascent', 'title-theme')).toBe('meadow-morning');
    const lastId = MUSIC_TRACKS.at(-1)?.id ?? 'title-theme';
    expect(resolveNextMusicSelection(lastId, 'title-theme')).toBe('title-theme');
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
