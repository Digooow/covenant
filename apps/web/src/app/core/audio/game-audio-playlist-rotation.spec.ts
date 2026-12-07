import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AudioStore } from '../stores/audio.store';
import { GameAudioDirectorStore } from '../stores/game-audio-director.store';
import {
  flushInitialRequests,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import {
  type MockDeck,
  configureGameAudioTestBed,
  createMockAudioFactory,
} from './game-audio-test.spec-helper';

async function advanceTrackOnEnded(deck: MockDeck | undefined): Promise<void> {
  deck?.triggerEnded();
  TestBed.tick();
  await Promise.resolve();
}

describe('Game Audio Director Combat Playlist Rotation', () => {
  let mockAudio: ReturnType<typeof createMockAudioFactory>;

  beforeEach(async () => {
    vi.useFakeTimers();
    resetBrowserPreferencesState();
    mockAudio = createMockAudioFactory();
    await configureGameAudioTestBed(mockAudio);
  });

  afterEach(() => {
    vi.useRealTimers();
    resetBrowserPreferencesState();
  });

  it('loops screen/region/city tracks until an event happens, while rotating PvP/combat/war tracks on ended', async () => {
    const router = TestBed.inject(Router);
    const audioStore = TestBed.inject(AudioStore);
    const director = TestBed.inject(GameAudioDirectorStore);
    const httpMock = TestBed.inject(HttpTestingController);

    await router.navigateByUrl('/');
    TestBed.tick();
    flushInitialRequests(httpMock);

    director.unlockFromUserGesture();
    await Promise.resolve();
    const titleDeck = mockAudio.created[0];
    expect(titleDeck?.loop).toBe(true);

    director.enterWorld({
      regionId: 'planicie-dos-marcos',
      cityId: 'porto-alvor',
      timeOfDay: 'day',
    });
    TestBed.tick();
    await Promise.resolve();
    const cityDeck = mockAudio.created[1];
    expect(director.activeTrack().id).toBe('city-orchard-bells');
    expect(cityDeck?.loop).toBe(true);
    await advanceTrackOnEnded(cityDeck);
    expect(director.activeTrack().id).toBe('city-orchard-bells');

    director.enterPvp();
    TestBed.tick();
    await Promise.resolve();
    expect(director.activeTrack().id).toBe('gods-complain');
    expect(titleDeck?.loop).toBe(false);

    await advanceTrackOnEnded(cityDeck);
    expect(director.activeTrack().id).toBe('gods-complain');

    await advanceTrackOnEnded(titleDeck);
    expect(director.activeTrack().id).toBe('covenant-reigns');
    expect(cityDeck?.src).toBe('/assets/game/audio/mus_war_covenant-reigns.mp3');
    expect(cityDeck?.loop).toBe(false);

    await advanceTrackOnEnded(cityDeck);
    expect(director.activeTrack().id).toBe('blade-threshold');

    let hiddenState = false;
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hiddenState);
    const hasFocusSpy = vi.spyOn(document, 'hasFocus').mockImplementation(() => !hiddenState);
    try {
      audioStore.setBackgroundMusicMode('keep');
      director.setWarActive(true, 'Porto Alvor');
      TestBed.tick();
      await Promise.resolve();
      expect(director.activeTrack().id).toBe('iron-crown-vow');
      expect(cityDeck?.loop).toBe(false);

      hiddenState = true;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('blur'));
      TestBed.tick();

      await advanceTrackOnEnded(cityDeck);
      expect(director.activeTrack().id).toBe('claim-the-crown');
      expect(titleDeck?.src).toBe('/assets/game/audio/mus_war_claim-the-crown.mp3');
      expect(titleDeck?.paused).toBe(false);
    } finally {
      hiddenSpy.mockRestore();
      hasFocusSpy.mockRestore();
    }

    director.setWarActive(false);
    director.clearCombat();
    director.selectMusic('iron-siege-decree');
    TestBed.tick();
    await Promise.resolve();
    expect(director.activeTrack().id).toBe('iron-siege-decree');
    expect(cityDeck?.loop).toBe(true);

    director.enterPvp();
    TestBed.tick();
    await Promise.resolve();
    expect(director.activeTrack().id).toBe('gods-complain');
    expect(titleDeck?.loop).toBe(false);
  });

  it('permite alternar entre repetir a faixa atual e avançar para a próxima ao terminar fora de combate', async () => {
    const router = TestBed.inject(Router);
    const director = TestBed.inject(GameAudioDirectorStore);
    const httpMock = TestBed.inject(HttpTestingController);

    await router.navigateByUrl('/inicio');
    TestBed.tick();
    flushInitialRequests(httpMock);

    director.unlockFromUserGesture();
    await Promise.resolve();
    const hubDeck = mockAudio.created[0];
    expect(director.activeTrack().id).toBe('hub-ascent');
    expect(director.musicEndBehavior()).toBe('repeat');
    expect(hubDeck?.loop).toBe(true);

    director.toggleMusicEndBehavior();
    TestBed.tick();
    await Promise.resolve();
    expect(director.musicEndBehavior()).toBe('advance');
    expect(hubDeck?.loop).toBe(false);

    await advanceTrackOnEnded(hubDeck);
    expect(director.activeTrack().id).toBe('meadow-morning');
    expect(director.activeTrack().pool).toBe('chilling');
    expect(director.musicSelection()).toBe('adaptive');

    const nextDeck = mockAudio.created[1];
    expect(nextDeck?.loop).toBe(false);
    await advanceTrackOnEnded(nextDeck);
    expect(director.activeTrack().id).toBe('iron-and-willow');

    // Quando sai do local parado e anda para uma cidade do mapa, a trilha acompanha o cenário.
    director.enterWorld({ regionId: 'enseada-da-brisa', cityId: 'porto-alvor', timeOfDay: 'day' });
    TestBed.tick();
    await Promise.resolve();
    expect(director.activeTrack().id).toBe('city-orchard-bells');

    director.toggleMusicEndBehavior();
    TestBed.tick();
    await Promise.resolve();
    expect(director.musicEndBehavior()).toBe('repeat');
    expect(nextDeck?.loop).toBe(true);

    await advanceTrackOnEnded(nextDeck);
    expect(director.activeTrack().id).toBe('city-orchard-bells');
  });
});
