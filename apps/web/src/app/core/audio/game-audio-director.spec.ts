import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { routes } from '../../app.routes';
import { AUTH_ACCESS_POLICY } from '../config/auth-access-policy';
import { TitleScreenComponent } from '../../features/title-screen/title-screen.component';
import { WorldAudioPanelComponent } from '../../shared/hud/world-audio-panel.component';
import { AudioStore } from '../stores/audio.store';
import { GameAudioDirectorStore } from '../stores/game-audio-director.store';
import { PrivacyConsentStore } from '../stores/privacy-consent.store';
import { WorldTickerStore } from '../stores/world-ticker.store';
import {
  flushInitialRequests,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import {
  AUDIO_ELEMENT_FACTORY,
  type AudioDeckHandle,
  MusicPlayerService,
} from './music-player.service';

interface MockDeck extends AudioDeckHandle {
  playCalls: number;
  pauseCalls: number;
  rejectNextPlay: boolean;
}

function createMockAudioFactory() {
  const created: MockDeck[] = [];
  const factory = (): AudioDeckHandle => {
    const deck: MockDeck = {
      src: '',
      loop: false,
      volume: 1,
      muted: false,
      preload: 'auto',
      paused: true,
      playCalls: 0,
      pauseCalls: 0,
      rejectNextPlay: false,
      play() {
        deck.playCalls += 1;
        if (deck.rejectNextPlay) {
          deck.rejectNextPlay = false;
          return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
        }
        deck.paused = false;
        return Promise.resolve();
      },
      pause() {
        deck.pauseCalls += 1;
        deck.paused = true;
      },
    };
    created.push(deck);
    return deck;
  };
  return { created, factory };
}

describe('Game Audio Director & Dual-Deck MusicPlayerService', () => {
  let mockAudio: ReturnType<typeof createMockAudioFactory>;

  beforeEach(async () => {
    vi.useFakeTimers();
    resetBrowserPreferencesState();
    mockAudio = createMockAudioFactory();

    await TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUTH_ACCESS_POLICY, useValue: { unlockGameFeaturesWithoutLogin: true } },
        { provide: AUDIO_ELEMENT_FACTORY, useValue: mockAudio.factory },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetBrowserPreferencesState();
  });

  it('waits for user gesture before playing, crossfades between tracks, and respects mute/music toggles', async () => {
    const router = TestBed.inject(Router);
    const audioStore = TestBed.inject(AudioStore);
    const director = TestBed.inject(GameAudioDirectorStore);
    const player = TestBed.inject(MusicPlayerService);
    const httpMock = TestBed.inject(HttpTestingController);

    await router.navigateByUrl('/');
    TestBed.tick();
    flushInitialRequests(httpMock);

    expect(director.activeTrack().id).toBe('title-theme');
    expect(player.playbackStatus()).toBe('awaiting-gesture');
    expect(mockAudio.created).toHaveLength(0);

    director.unlockFromUserGesture();
    await Promise.resolve();
    expect(mockAudio.created).toHaveLength(1);
    expect(mockAudio.created[0]?.src).toBe('/assets/game/audio/mus_screen_title-theme.mp3');
    expect(player.playbackStatus()).toBe('playing');

    vi.advanceTimersByTime(1200);
    expect(mockAudio.created[0]?.volume).toBeCloseTo(audioStore.musicVolume(), 2);

    await router.navigateByUrl('/inicio');
    TestBed.tick();
    await Promise.resolve();

    expect(director.activeTrack().id).toBe('hub-ascent');
    expect(mockAudio.created).toHaveLength(2);
    expect(mockAudio.created[1]?.src).toBe('/assets/game/audio/mus_hub_prelude-to-the-ascent.mp3');

    vi.advanceTimersByTime(1200);
    expect(mockAudio.created[0]?.paused).toBe(true);
    expect(mockAudio.created[1]?.paused).toBe(false);

    audioStore.setMuted(true);
    TestBed.tick();
    expect(player.playbackStatus()).toBe('muted');
    expect(mockAudio.created[1]?.paused).toBe(true);

    audioStore.setMuted(false);
    TestBed.tick();
    await Promise.resolve();
    expect(player.playbackStatus()).toBe('playing');
  });

  it('handles route, origin, region, city, day/night, PvP, attack, and guild war transitions with proper priority', async () => {
    const router = TestBed.inject(Router);
    const director = TestBed.inject(GameAudioDirectorStore);
    const ticker = TestBed.inject(WorldTickerStore);
    director.unlockFromUserGesture();

    await router.navigateByUrl('/personagem');
    TestBed.tick();
    expect(director.activeTrack().id).toBe('hub-ascent');

    director.previewOrigin('harbor');
    expect(director.activeTrack().id).toBe('rising-sun-oaths');

    director.enterWorld({
      regionId: 'planicie-dos-marcos',
      timeOfDay: 'day',
    });
    expect(director.activeTrack().id).toBe('meadow-morning');

    director.enterCity('porto-alvor');
    expect(director.activeTrack().id).toBe('city-orchard-bells');

    director.setTimeOfDay('night');
    expect(director.activeTrack().id).toBe('merchants-midnight-shelf');

    director.enterCity('cidadela-do-pacto');
    expect(director.activeTrack().id).toBe('fallen-flute');

    director.notifyAttackedByPlayer('Vesper');
    expect(director.activeTrack().id).toBe('blade-threshold');

    ticker.handleGlobalEvent({
      eventId: '550e8400-e29b-41d4-a716-446655440010',
      eventType: 'world.war.started',
      accountId: '550e8400-e29b-41d4-a716-446655440000',
      username: 'Comandante',
      summary: 'Guerra declarada em Porto Alvor',
      occurredAt: new Date().toISOString(),
      traceId: null,
    });
    expect(director.activeTrack().id).toBe('iron-crown-vow');

    director.clearCombat();
    expect(director.activeTrack().id).toBe('iron-crown-vow');

    director.setWarActive(false);
    expect(director.activeTrack().id).toBe('fallen-flute');
    expect(director.history().length).toBeGreaterThanOrEqual(5);
  });

  it('persists music enabled and music volume under functional opt-in and clears on essential-only', () => {
    const privacy = TestBed.inject(PrivacyConsentStore);
    const audio = TestBed.inject(AudioStore);

    privacy.acceptEssentialOnly();
    audio.setMusicEnabled(false);
    audio.setMusicVolume(0.75);
    expect(globalThis.localStorage.getItem('covenant_audio_music')).toBeNull();
    expect(globalThis.localStorage.getItem('covenant_audio_music_volume')).toBeNull();

    privacy.acceptAll();
    audio.setMusicEnabled(false);
    audio.setMusicVolume(0.8);
    expect(globalThis.localStorage.getItem('covenant_audio_music')).toBe('false');
    expect(globalThis.localStorage.getItem('covenant_audio_music_volume')).toBe('0.8');

    privacy.acceptEssentialOnly();
    expect(globalThis.localStorage.getItem('covenant_audio_music')).toBeNull();
    expect(globalThis.localStorage.getItem('covenant_audio_music_volume')).toBeNull();
  });

  it('allows toggling title audio pill and triggering world/city/day-night/PvP/war changes from WorldAudioPanelComponent', async () => {
    const router = TestBed.inject(Router);
    const director = TestBed.inject(GameAudioDirectorStore);
    await router.navigateByUrl('/');

    const titleFixture = TestBed.createComponent(TitleScreenComponent);
    titleFixture.detectChanges();
    const titlePill = titleFixture.nativeElement.querySelector(
      '.start-audio-pill',
    ) as HTMLButtonElement;
    expect(titlePill.textContent).toContain('Música: Desligada');
    titlePill.click();
    TestBed.tick();
    await Promise.resolve();
    titleFixture.detectChanges();
    expect(titlePill.textContent).toContain('Música: Ligada');

    titlePill.click();
    TestBed.tick();
    titleFixture.detectChanges();
    expect(titlePill.textContent).toContain('Música: Desligada');

    titlePill.click();
    TestBed.tick();
    await Promise.resolve();
    titleFixture.detectChanges();
    expect(titlePill.textContent).toContain('Música: Ligada');

    await router.navigateByUrl('/mundo');
    expect(router.url).toBe('/mundo');
    const panelFixture = TestBed.createComponent(WorldAudioPanelComponent);
    panelFixture.detectChanges();
    const buttons = Array.from(
      panelFixture.nativeElement.querySelectorAll('.wac-chip'),
    ) as HTMLButtonElement[];
    const clickChip = (label: string) => {
      const btn = buttons.find((item) => item.textContent?.trim() === label);
      expect(btn).toBeDefined();
      btn?.click();
      panelFixture.detectChanges();
    };

    clickChip('Porto Alvor');
    expect(director.activeTrack().id).toBe('city-orchard-bells');

    clickChip('Noite');
    expect(director.activeTrack().id).toBe('merchants-midnight-shelf');

    clickChip('Atacado por Player');
    expect(director.activeTrack().id).toBe('blade-threshold');

    clickChip('Guerra de Guildas');
    expect(director.activeTrack().id).toBe('iron-crown-vow');

    clickChip('Paz');
    expect(director.activeTrack().id).toBe('merchants-midnight-shelf');
  });

  it('plays the manually selected track, keeps war interrupts and persists the choice under opt-in', async () => {
    const router = TestBed.inject(Router);
    const privacy = TestBed.inject(PrivacyConsentStore);
    const director = TestBed.inject(GameAudioDirectorStore);
    privacy.acceptAll();
    await router.navigateByUrl('/inicio');
    TestBed.tick();
    expect(director.activeTrack().id).toBe('hub-ascent');

    director.selectMusic('sabado-de-zoeira');
    TestBed.tick();
    await Promise.resolve();
    expect(director.activeTrack().id).toBe('sabado-de-zoeira');
    expect(director.musicSelection()).toBe('sabado-de-zoeira');
    expect(globalThis.localStorage.getItem('covenant_audio_music_selection')).toBe(
      'sabado-de-zoeira',
    );
    expect(mockAudio.created.at(-1)?.src).toBe(
      '/assets/game/audio/mus_tavern_sabado-de-zoeira.mp3',
    );
    expect(director.history()[0]?.contextLabel).toBe('Seleção manual');

    director.setWarActive(true, 'Porto Alvor');
    expect(director.activeTrack().id).toBe('iron-crown-vow');
    director.setWarActive(false);
    expect(director.activeTrack().id).toBe('sabado-de-zoeira');

    director.skipToNextTrack();
    expect(director.activeTrack().id).toBe('gods-complain');

    director.selectMusic('adaptive');
    expect(director.activeTrack().id).toBe('hub-ascent');
    expect(globalThis.localStorage.getItem('covenant_audio_music_selection')).toBe('adaptive');
  });

  it('supports off (Parar), low (Diminuir 25%), and keep (Continuar) when minimized or blurred, including mid-crossfade', async () => {
    const router = TestBed.inject(Router);
    const audioStore = TestBed.inject(AudioStore);
    const director = TestBed.inject(GameAudioDirectorStore);
    const player = TestBed.inject(MusicPlayerService);
    const httpMock = TestBed.inject(HttpTestingController);

    await router.navigateByUrl('/');
    TestBed.tick();
    flushInitialRequests(httpMock);

    director.unlockFromUserGesture();
    await Promise.resolve();
    const initialDeck = mockAudio.created[0];
    expect(initialDeck).toBeDefined();
    vi.advanceTimersByTime(1200);
    const fullTitleVolume = audioStore.musicVolume();
    expect(initialDeck?.volume).toBeCloseTo(fullTitleVolume, 2);

    let hiddenState = false;
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hiddenState);
    const hasFocusSpy = vi.spyOn(document, 'hasFocus').mockImplementation(() => !hiddenState);

    try {
      // 1) Modo 'off' (Parar): pausa ao minimizar e retoma ao voltar ao primeiro plano
      audioStore.setBackgroundMusicMode('off');
      TestBed.tick();
      hiddenState = true;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('blur'));
      TestBed.tick();
      expect(player.playbackStatus()).toBe('paused');
      expect(initialDeck?.paused).toBe(true);

      hiddenState = false;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('focus'));
      TestBed.tick();
      await Promise.resolve();
      expect(player.playbackStatus()).toBe('playing');
      expect(initialDeck?.paused).toBe(false);
      expect(initialDeck?.volume).toBeCloseTo(fullTitleVolume, 2);

      // 2) Modo 'low' (Diminuir): mesmo no meio de um crossfade, baixa para 25% e completa sem travar timer
      audioStore.setBackgroundMusicMode('low');
      TestBed.tick();
      await router.navigateByUrl('/inicio');
      TestBed.tick();
      await Promise.resolve();
      const hubDeck = mockAudio.created[1];
      expect(hubDeck).toBeDefined();

      // Minimiza durante o crossfade (sem avançar os 1200ms ainda)
      hiddenState = true;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('blur'));
      TestBed.tick();
      const hubGain = director.activeTrack().gain;
      expect(player.playbackStatus()).toBe('playing');
      expect(hubDeck?.paused).toBe(false);
      expect(hubDeck?.volume).toBeCloseTo(audioStore.musicVolume() * hubGain * 0.25, 3);
      expect(initialDeck?.paused).toBe(true);

      // Restaura janela -> volta ao volume cheio
      hiddenState = false;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('focus'));
      TestBed.tick();
      expect(hubDeck?.volume).toBeCloseTo(audioStore.musicVolume() * hubGain, 3);

      // 3) Modo 'keep' (Continuar): mantém volume cheio mesmo minimizado e em trocas de faixa em segundo plano
      audioStore.setBackgroundMusicMode('keep');
      TestBed.tick();
      hiddenState = true;
      document.dispatchEvent(new Event('visibilitychange'));
      globalThis.dispatchEvent(new Event('blur'));
      TestBed.tick();
      expect(player.playbackStatus()).toBe('playing');
      expect(hubDeck?.volume).toBeCloseTo(audioStore.musicVolume() * hubGain, 3);

      director.setWarActive(true, 'Porto Alvor');
      TestBed.tick();
      await Promise.resolve();
      expect(mockAudio.created).toHaveLength(2);
      expect(initialDeck?.src).toBe('/assets/game/audio/mus_war_vow-of-the-iron-crown.mp3');
      expect(initialDeck?.paused).toBe(false);
      expect(initialDeck?.volume).toBeCloseTo(
        audioStore.musicVolume() * director.activeTrack().gain,
        3,
      );
    } finally {
      hiddenSpy.mockRestore();
      hasFocusSpy.mockRestore();
    }
  });
});
