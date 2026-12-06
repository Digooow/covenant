import {
  type GameMusicState,
  MUSIC_CATEGORIES,
  MUSIC_CATEGORY_LABELS,
  MUSIC_SELECTION_ADAPTIVE,
  type MusicCategory,
  type MusicSelection,
  MusicSelectionSchema,
} from '../schemas/audio.schemas';
import { MUSIC_TRACKS, MUSIC_TRACK_MAP, type MusicTrackSpec } from './soundtrack-catalog';
import { type MusicResolution, resolveActiveMusicResolution } from './soundtrack-director';

export interface MusicTrackGroup {
  readonly category: MusicCategory;
  readonly label: string;
  readonly tracks: readonly MusicTrackSpec[];
}

/** Faixas agrupadas por categoria, na ordem de `MUSIC_CATEGORIES`, para o seletor de trilha. */
export const MUSIC_TRACK_GROUPS: readonly MusicTrackGroup[] = MUSIC_CATEGORIES.map((category) => ({
  category,
  label: MUSIC_CATEGORY_LABELS[category],
  tracks: MUSIC_TRACKS.filter((track) => track.category === category),
})).filter((group) => group.tracks.length > 0);

const MANUAL_SELECTION_PRIORITY = 60;

export function parseMusicSelection(raw: unknown): MusicSelection {
  const parsed = MusicSelectionSchema.safeParse(raw);
  return parsed.success ? parsed.data : MUSIC_SELECTION_ADAPTIVE;
}

/**
 * Resolve a faixa que deve tocar: a escolha manual do jogador substitui a trilha
 * ambiente e a tela inicial, mas PvP e guerra (`urgentInterrupt`) continuam interrompendo.
 */
export function resolvePlayableMusicResolution(
  state: GameMusicState,
  selection: MusicSelection,
): MusicResolution {
  const adaptive = resolveActiveMusicResolution(state);
  if (selection === MUSIC_SELECTION_ADAPTIVE || adaptive.track.urgentInterrupt) {
    return adaptive;
  }
  const manualTrack = MUSIC_TRACK_MAP[selection];
  return {
    track: manualTrack.loop ? manualTrack : { ...manualTrack, endBehavior: 'repeat', loop: true },
    priority: MANUAL_SELECTION_PRIORITY,
    reason: 'Escolha manual do jogador',
    contextLabel: 'Seleção manual',
  };
}

/** Avança para a próxima faixa do catálogo; a partir do modo adaptativo, parte da faixa atual. */
export function resolveNextMusicSelection(
  selection: MusicSelection,
  currentTrackId: MusicTrackSpec['id'],
): MusicSelection {
  const anchorId = selection === MUSIC_SELECTION_ADAPTIVE ? currentTrackId : selection;
  const currentIndex = MUSIC_TRACKS.findIndex((track) => track.id === anchorId);
  const nextTrack = MUSIC_TRACKS[(currentIndex + 1) % MUSIC_TRACKS.length];
  return nextTrack?.id ?? MUSIC_SELECTION_ADAPTIVE;
}
