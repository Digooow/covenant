import { type MusicPlaybackTarget, clampUnitGain } from './music-crossfade.util';

export interface DeckEndedSnapshot {
  readonly deckIndex: 0 | 1;
  readonly activeIndex: 0 | 1;
  readonly pendingSource: string | null;
  readonly activeSource: string | null;
  readonly documentHidden: boolean;
}

export function isPlaybackSilenced(target: MusicPlaybackTarget): boolean {
  return target.muted || !target.enabled || target.masterVolume <= 0;
}

export function isPausedByHiddenTab(target: MusicPlaybackTarget, documentHidden: boolean): boolean {
  return documentHidden && !target.keepPlayingWhenHidden;
}

export function resolveTargetVolume(target: MusicPlaybackTarget): number {
  return clampUnitGain(target.track.gain * target.masterVolume);
}

export function shouldAdvanceAfterDeckEnded(
  target: MusicPlaybackTarget | null,
  snapshot: DeckEndedSnapshot,
): target is MusicPlaybackTarget {
  if (!target || snapshot.deckIndex !== snapshot.activeIndex || snapshot.pendingSource !== null) {
    return false;
  }
  if (snapshot.activeSource !== target.track.assetPath) {
    return false;
  }
  if (target.track.loop || target.track.endBehavior !== 'advance') {
    return false;
  }
  return !isPlaybackSilenced(target) && !isPausedByHiddenTab(target, snapshot.documentHidden);
}
