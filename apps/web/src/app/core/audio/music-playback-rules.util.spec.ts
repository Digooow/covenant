import { MUSIC_TRACKS, type MusicTrackSpec } from '@covenant/shared';
import type { MusicPlaybackTarget } from './music-crossfade.util';
import {
  type DeckEndedSnapshot,
  isPausedByHiddenTab,
  isPlaybackSilenced,
  resolveTargetVolume,
  shouldAdvanceAfterDeckEnded,
} from './music-playback-rules.util';

const BASE_TRACK = MUSIC_TRACKS[0] as MusicTrackSpec;
const ADVANCING_TRACK: MusicTrackSpec = {
  ...BASE_TRACK,
  loop: false,
  endBehavior: 'advance',
  gain: 0.8,
};

function createTarget(overrides: Partial<MusicPlaybackTarget> = {}): MusicPlaybackTarget {
  return { track: ADVANCING_TRACK, enabled: true, muted: false, masterVolume: 0.5, ...overrides };
}

const ACTIVE_SNAPSHOT: DeckEndedSnapshot = {
  deckIndex: 0,
  activeIndex: 0,
  pendingSource: null,
  activeSource: ADVANCING_TRACK.assetPath,
  documentHidden: false,
};

describe('music playback rules', () => {
  it('treats muted, disabled or zero-volume targets as silenced', () => {
    expect(isPlaybackSilenced(createTarget())).toBe(false);
    expect(isPlaybackSilenced(createTarget({ muted: true }))).toBe(true);
    expect(isPlaybackSilenced(createTarget({ enabled: false }))).toBe(true);
    expect(isPlaybackSilenced(createTarget({ masterVolume: 0 }))).toBe(true);
  });

  it('pauses on a hidden tab unless the target keeps playing in background', () => {
    expect(isPausedByHiddenTab(createTarget(), true)).toBe(true);
    expect(isPausedByHiddenTab(createTarget(), false)).toBe(false);
    expect(isPausedByHiddenTab(createTarget({ keepPlayingWhenHidden: true }), true)).toBe(false);
  });

  it('multiplies track gain by master volume and clamps it to the unit range', () => {
    expect(resolveTargetVolume(createTarget())).toBeCloseTo(0.4);
    expect(resolveTargetVolume(createTarget({ masterVolume: 5 }))).toBe(1);
  });

  it('advances only when the active advancing track ends audibly', () => {
    expect(shouldAdvanceAfterDeckEnded(createTarget(), ACTIVE_SNAPSHOT)).toBe(true);
    expect(shouldAdvanceAfterDeckEnded(null, ACTIVE_SNAPSHOT)).toBe(false);
  });

  it.each<[string, Partial<DeckEndedSnapshot>]>([
    ['the outgoing deck ended', { deckIndex: 1 }],
    ['another track is loading', { pendingSource: 'next.mp3' }],
    ['the deck holds another track', { activeSource: 'other.mp3' }],
    ['the tab is hidden', { documentHidden: true }],
  ])('does not advance when %s', (_label, overrides) => {
    expect(shouldAdvanceAfterDeckEnded(createTarget(), { ...ACTIVE_SNAPSHOT, ...overrides })).toBe(
      false,
    );
  });

  it('does not advance looping, repeating or silenced tracks', () => {
    const looping = createTarget({ track: { ...ADVANCING_TRACK, loop: true } });
    const repeating = createTarget({ track: { ...ADVANCING_TRACK, endBehavior: 'repeat' } });

    expect(shouldAdvanceAfterDeckEnded(looping, ACTIVE_SNAPSHOT)).toBe(false);
    expect(shouldAdvanceAfterDeckEnded(repeating, ACTIVE_SNAPSHOT)).toBe(false);
    expect(shouldAdvanceAfterDeckEnded(createTarget({ muted: true }), ACTIVE_SNAPSHOT)).toBe(false);
  });
});
