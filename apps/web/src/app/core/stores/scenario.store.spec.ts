import { DOCUMENT } from '@angular/common';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrivacyConsentStore } from './privacy-consent.store';
import { QualityStore } from './quality.store';
import { ScenarioStore } from './scenario.store';

describe('ScenarioStore', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('transitions from contextual to a concrete scenario and starts rotation when toggleAuto turns on', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: PrivacyConsentStore,
          useValue: {
            canPersistFunctionalPreferences: () => true,
          },
        },
        {
          provide: QualityStore,
          useValue: {
            tier: () => 'balanced',
          },
        },
      ],
    });

    const store = TestBed.inject(ScenarioStore);
    expect(store.activeScenario()).toBe('contextual');
    expect(store.autoEnabled()).toBe(false);

    store.toggleAuto();
    const firstConcrete = store.activeScenario();
    expect(store.autoEnabled()).toBe(true);
    expect(firstConcrete).not.toBe('contextual');

    vi.advanceTimersByTime(14_001);
    expect(store.activeScenario()).not.toBe(firstConcrete);
  });

  it('strips query strings and URL fragments when resolving route scenarios', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'personagem', children: [] },
          { path: 'mundo', children: [] },
        ]),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: PrivacyConsentStore,
          useValue: { canPersistFunctionalPreferences: () => false },
        },
        { provide: QualityStore, useValue: { tier: () => 'balanced' } },
      ],
    });
    const store = TestBed.inject(ScenarioStore);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/personagem#aparencia');
    expect(store.resolveEffectiveScenarioId()).toBe('criacao');

    await router.navigateByUrl('/mundo?modo=mapa#spawn');
    expect(store.routeScenarioId()).toBe('vale');
  });

  it('pauses automatic rotation using the injected DOCUMENT when the tab is hidden', () => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: PrivacyConsentStore,
          useValue: { canPersistFunctionalPreferences: () => false },
        },
        { provide: QualityStore, useValue: { tier: () => 'balanced' } },
      ],
    });
    const doc = TestBed.inject(DOCUMENT);
    const store = TestBed.inject(ScenarioStore);
    store.toggleAuto();
    const initial = store.activeScenario();

    const hiddenSpy = vi.spyOn(doc, 'hidden', 'get').mockReturnValue(true);
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(14_001);
    expect(store.activeScenario()).toBe(initial);

    hiddenSpy.mockRestore();
  });
});
