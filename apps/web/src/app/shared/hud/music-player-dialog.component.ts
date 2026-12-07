import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  BATTLE_TRACKS,
  CHILLING_TRACKS,
  MUSIC_CHILLING_FOCUS_FILTERS,
  MUSIC_CHILLING_FOCUS_LABELS,
  MUSIC_PLAYER_SOURCES,
  MUSIC_PLAYER_SOURCE_LABELS,
  MUSIC_POOL_PLAY_MODES,
  MUSIC_POOL_PLAY_MODE_LABELS,
  MUSIC_TRACK_MAP,
  type MusicChillingFocus,
  type MusicPlayerSource,
  type MusicPool,
  type MusicPoolPlayMode,
  type MusicTrackId,
  type PoolTrackMutationResult,
  SCENARIO_EVENT_CATALOG,
} from '@covenant/shared';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { DialogLightDismissDirective } from '../directives/dialog-light-dismiss.directive';
import { MusicTrackBrowserComponent } from './music-track-browser.component';

type PlayerDialogTab = 'chilling' | 'battle' | 'scenarios';

@Component({
  selector: 'cov-music-player-dialog',
  imports: [DialogLightDismissDirective, MusicTrackBrowserComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './music-player-dialog.component.html',
  styleUrl: './music-player-dialog.component.scss',
})
export class MusicPlayerDialogComponent {
  readonly audio = inject(AudioStore);
  readonly director = inject(GameAudioDirectorStore);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('playerDialogEl');

  readonly activeTab = signal<PlayerDialogTab>('chilling');
  readonly feedbackMessage = signal<{
    readonly tone: 'ok' | 'error';
    readonly text: string;
  } | null>(null);

  readonly playerSources = MUSIC_PLAYER_SOURCES;
  readonly sourceLabels = MUSIC_PLAYER_SOURCE_LABELS;
  readonly chillingFocusOptions = MUSIC_CHILLING_FOCUS_FILTERS;
  readonly chillingFocusLabels = MUSIC_CHILLING_FOCUS_LABELS;
  readonly playModes = MUSIC_POOL_PLAY_MODES;
  readonly playModeLabels = MUSIC_POOL_PLAY_MODE_LABELS;
  readonly scenarios = SCENARIO_EVENT_CATALOG;
  readonly trackMap = MUSIC_TRACK_MAP;

  readonly chillingTotalCount = CHILLING_TRACKS.length;
  readonly battleTotalCount = BATTLE_TRACKS.length;
  readonly chillingAllowedCount = computed(
    () => CHILLING_TRACKS.length - this.audio.playerPreferences().chilling.excludedTrackIds.length,
  );
  readonly battleAllowedCount = computed(
    () => BATTLE_TRACKS.length - this.audio.playerPreferences().battle.excludedTrackIds.length,
  );
  readonly excludedTrackIdsSet = computed(() => {
    const prefs = this.audio.playerPreferences();
    return new Set([...prefs.chilling.excludedTrackIds, ...prefs.battle.excludedTrackIds]);
  });

  constructor() {
    effect(() => {
      const open = this.director.playerDialogOpen();
      const dialog = this.dialogRef()?.nativeElement;
      if (!dialog) {
        return;
      }
      if (open && !dialog.open && typeof dialog.showModal === 'function') {
        this.feedbackMessage.set(null);
        dialog.showModal();
      } else if (!open && dialog.open) {
        dialog.close();
      }
    });
  }

  onNativeClose(): void {
    this.director.closePlayerDialog();
  }

  selectTab(tab: PlayerDialogTab): void {
    this.activeTab.set(tab);
    this.feedbackMessage.set(null);
  }

  setSource(source: MusicPlayerSource): void {
    this.audio.setPlayerSource(source);
    this.director.unlockFromUserGesture();
    this.feedbackMessage.set({
      tone: 'ok',
      text:
        source === 'custom'
          ? 'Player Personalizado ativo: suas listas Chilling e Batalha assumem o controle.'
          : 'Modo Mapa & Eventos ativo: cada cenário e evento define a trilha automática.',
    });
  }

  setChillingFocus(focus: MusicChillingFocus): void {
    this.audio.setChillingFocus(focus);
    this.director.unlockFromUserGesture();
  }

  setPoolPlayMode(pool: MusicPool, mode: MusicPoolPlayMode): void {
    this.audio.setPoolPlayMode(pool, mode);
    this.director.unlockFromUserGesture();
  }

  onToggleAllowed(
    pool: MusicPool,
    event: { readonly trackId: MusicTrackId; readonly allowed: boolean },
  ): void {
    const result = this.director.setTrackAllowed(pool, event.trackId, event.allowed);
    this.reportMutationResult(
      result,
      event.allowed ? 'Faixa reativada na lista.' : 'Faixa marcada como Nunca tocar.',
    );
  }

  onPinTrack(pool: MusicPool, trackId: MusicTrackId | null): void {
    const result = this.director.pinTrackInPool(pool, trackId);
    const label = trackId ? MUSIC_TRACK_MAP[trackId].title : 'Nenhuma';
    this.reportMutationResult(
      result,
      trackId ? `"${label}" fixada como favorita neste grupo.` : 'Favorita removida da lista.',
    );
  }

  onPreviewTrack(trackId: MusicTrackId): void {
    this.director.selectMusic(trackId);
    this.feedbackMessage.set({
      tone: 'ok',
      text: `Reproduzindo agora: ${MUSIC_TRACK_MAP[trackId].title}.`,
    });
  }

  onExcludeCurrent(): void {
    const result = this.director.excludeCurrentTrack();
    this.reportMutationResult(result, 'Faixa bloqueada e substituída dentro do mesmo grupo.');
  }

  onResetDefaults(): void {
    this.audio.resetPlayerPreferences();
    this.director.unlockFromUserGesture();
    this.feedbackMessage.set({
      tone: 'ok',
      text: 'Listas e preferências musicais restauradas para o padrão.',
    });
  }

  private reportMutationResult(result: PoolTrackMutationResult, successText: string): void {
    if (!result.ok && result.reason === 'last-track-in-pool') {
      this.feedbackMessage.set({
        tone: 'error',
        text: 'Mantenha pelo menos 1 música permitida nesta lista.',
      });
      return;
    }
    if (!result.ok && result.reason === 'cross-pool-rejected') {
      this.feedbackMessage.set({
        tone: 'error',
        text: 'Regra estrita: Chilling e Batalha & Fúria não podem ser misturadas.',
      });
      return;
    }
    this.feedbackMessage.set({ tone: 'ok', text: successText });
  }
}
