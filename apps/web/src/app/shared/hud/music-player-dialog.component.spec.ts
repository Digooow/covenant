import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { BATTLE_TRACKS, CHILLING_TRACKS } from '@covenant/shared';
import { AUDIO_ELEMENT_FACTORY, type AudioDeckHandle } from '../../core/audio/music-player.service';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { resetBrowserPreferencesState } from '../../testing/test-fixtures.spec-helper';
import { MusicPlayerDialogComponent } from './music-player-dialog.component';

@Component({ selector: 'cov-dialog-stub', template: '' })
class DialogStubComponent {}

function createSilentDeck(): AudioDeckHandle {
  return {
    src: '',
    loop: false,
    volume: 1,
    muted: false,
    preload: 'auto',
    paused: true,
    play: () => Promise.resolve(),
    pause: () => undefined,
  };
}

describe('MusicPlayerDialogComponent · Player Personalizado', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [MusicPlayerDialogComponent],
      providers: [
        provideRouter([{ path: '**', component: DialogStubComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUDIO_ELEMENT_FACTORY, useValue: createSilentDeck },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  function renderOpenDialog() {
    const director = TestBed.inject(GameAudioDirectorStore);
    const audio = TestBed.inject(AudioStore);
    director.openPlayerDialog();
    const fixture = TestBed.createComponent(MusicPlayerDialogComponent);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, director, audio };
  }

  it('mantém separação estrita entre as abas Chilling / Relaxante e Batalha & Fúria', () => {
    const { fixture, root } = renderOpenDialog();

    const chillingItems = root.querySelectorAll('#mpd-panel-chilling .mtb-track');
    expect(chillingItems).toHaveLength(CHILLING_TRACKS.length);
    expect(root.querySelector('#mpd-panel-chilling')?.textContent).toContain(
      'A Blade Upon the Threshold',
    );
    expect(root.querySelector('#mpd-panel-chilling')?.textContent).not.toContain(
      'Where the Gods Complain',
    );

    const battleTabBtn = root.querySelector('#mpd-tab-battle') as HTMLButtonElement;
    battleTabBtn.click();
    fixture.detectChanges();

    const battleItems = root.querySelectorAll('#mpd-panel-battle .mtb-track');
    expect(battleItems).toHaveLength(BATTLE_TRACKS.length);
    expect(root.querySelector('#mpd-panel-battle')?.textContent).not.toContain(
      'A Blade Upon the Threshold',
    );
    expect(root.querySelector('#mpd-panel-battle')?.textContent).not.toContain(
      'Morning in the High Meadow',
    );
  });

  it('alterna foco Chilling, modo de playlist, exclusão de faixa e Player Personalizado', () => {
    const { fixture, root, director, audio } = renderOpenDialog();

    const customSourceBtn = Array.from(root.querySelectorAll('.mpd-source-btn')).find((btn) =>
      btn.textContent?.includes('Player Personalizado'),
    ) as HTMLButtonElement;
    customSourceBtn.click();
    fixture.detectChanges();
    expect(audio.playerPreferences().source).toBe('custom');

    const energeticBtn = Array.from(root.querySelectorAll('.mpd-ctrl-chip')).find((btn) =>
      btn.textContent?.includes('Só Energéticas'),
    ) as HTMLButtonElement;
    energeticBtn.click();
    fixture.detectChanges();
    expect(audio.playerPreferences().chillingFocus).toBe('energetic');
    expect(root.querySelectorAll('#mpd-panel-chilling .mtb-track').length).toBeLessThan(
      CHILLING_TRACKS.length,
    );

    const shuffleBtn = Array.from(root.querySelectorAll('.mpd-ctrl-chip')).find((btn) =>
      btn.textContent?.includes('Playlist aleatória'),
    ) as HTMLButtonElement;
    shuffleBtn.click();
    fixture.detectChanges();
    expect(audio.playerPreferences().chilling.playMode).toBe('shuffle');

    const blockBtn = root.querySelector(
      '#mpd-panel-chilling .mtb-action-btn:last-child',
    ) as HTMLButtonElement;
    blockBtn.click();
    fixture.detectChanges();
    expect(audio.playerPreferences().chilling.excludedTrackIds).toHaveLength(1);

    director.enterWorld({ regionId: 'planicie-dos-marcos', timeOfDay: 'day' });
    director.enterPvp();
    fixture.detectChanges();
    expect(director.activeTrack().pool).toBe('battle');
  });
});
