import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { routes } from '../../app.routes';
import { AUTH_ACCESS_POLICY } from '../config/auth-access-policy';
import { AUDIO_ELEMENT_FACTORY, type AudioDeckHandle } from './music-player.service';

export interface MockDeck extends AudioDeckHandle {
  playCalls: number;
  pauseCalls: number;
  rejectNextPlay: boolean;
  triggerEnded: () => void;
}

export function createMockAudioFactory() {
  const created: MockDeck[] = [];
  const factory = (): AudioDeckHandle => {
    const endedListeners = new Set<() => void>();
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
      addEventListener(type, listener) {
        if (type === 'ended') {
          endedListeners.add(listener);
        }
      },
      removeEventListener(type, listener) {
        if (type === 'ended') {
          endedListeners.delete(listener);
        }
      },
      triggerEnded() {
        deck.paused = true;
        for (const listener of endedListeners) {
          listener();
        }
      },
    };
    created.push(deck);
    return deck;
  };
  return { created, factory };
}

export async function configureGameAudioTestBed(
  mockAudio: ReturnType<typeof createMockAudioFactory>,
) {
  await TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AUTH_ACCESS_POLICY, useValue: { unlockGameFeaturesWithoutLogin: true } },
      { provide: AUDIO_ELEMENT_FACTORY, useValue: mockAudio.factory },
    ],
  }).compileComponents();
}
