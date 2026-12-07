import type { HttpTestingController } from '@angular/common/http/testing';
import type { AudioDeckHandle } from '../core/audio/music-player.service';
import {
  type AccountProfile,
  CHARACTER_INITIAL_PRESETS,
  type CharacterSheet,
  buildInitialAttributes,
  computeCharacterDerivedVitals,
  getCharacterOriginByKey,
} from '@covenant/shared';

const TEST_STORAGE_KEYS = [
  'covenant_perf_pref',
  'covenant_cenario_ativo',
  'covenant_cenario_auto',
  'covenant_audio_muted',
  'covenant_audio_sfx',
  'covenant_audio_music',
  'covenant_audio_music_volume',
  'covenant_audio_music_selection',
  'covenant_audio_music_end_behavior',
  'covenant_lgpd_ack',
  'covenant_active_character',
  'covenant_systems_sidebar_pinned',
  'backgroundMusicMode',
  'backgroundSfxMode',
] as const;

export function resetBrowserPreferencesState(): void {
  document.cookie = 'covenant_consent=; Path=/; Max-Age=0';
  for (const key of TEST_STORAGE_KEYS) {
    globalThis.localStorage.removeItem(key);
  }
}

export function flushInitialRequests(
  httpMock: HttpTestingController,
  options?: { readonly authenticated?: boolean; readonly account?: AccountProfile },
): void {
  httpMock
    .match('/health/ready')
    .forEach((req) => req.flush(null, { status: 503, statusText: 'Down' }));
  httpMock
    .match('/api/v1/system/bootstrap')
    .forEach((req) => req.flush(null, { status: 503, statusText: 'Down' }));
  httpMock
    .match('/api/v1/auth/providers')
    .forEach((req) => req.flush({ googleEnabled: false, webauthnEnabled: true }));
  httpMock.match('/api/v1/auth/session').forEach((req) => {
    if (options?.authenticated && options.account) {
      req.flush({
        authenticated: true,
        sessionState: 'AUTHENTICATED',
        mfaMethods: options.account.mfaEnabled ? ['totp'] : [],
        expiresInSec: 900,
        account: options.account,
      });
      return;
    }
    req.flush({ authenticated: false, canRefresh: false });
  });
}

export function createAccountFixture(overrides?: Partial<AccountProfile>): AccountProfile {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    username: 'KaelNorte',
    email: 'kael@covenant.dev',
    emailVerifiedAt: null,
    mfaEnabled: false,
    hasPassword: true,
    role: 'PLAYER',
    lastMapId: 'covenant-haven',
    lastX: 400,
    lastY: 320,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

export function createCharacterSheetFixture(overrides?: Partial<CharacterSheet>): CharacterSheet {
  const balanced = CHARACTER_INITIAL_PRESETS[0];
  if (!balanced) {
    throw new Error('Missing default balanced preset.');
  }
  const attrs = buildInitialAttributes(balanced.allocation);
  const vitals = computeCharacterDerivedVitals(1, attrs);
  const origin = getCharacterOriginByKey('settler');
  const now = new Date().toISOString();

  return {
    id: '660e8400-e29b-41d4-a716-446655440000',
    accountId: '550e8400-e29b-41d4-a716-446655440000',
    name: 'Kael Norte',
    originKey: origin.key,
    originLabel: origin.label,
    startingRegionName: origin.startingRegionName,
    classlessMode: true,
    appearance: {
      bodyModel: 'male',
      skinTone: 'ochre',
      hairStyle: 'short',
      hairColor: 'obsidian',
      outfitStyle: 'tunic',
      outfitColor: 'forest',
    },
    level: 1,
    totalSkillMilestones: 12,
    availableAttributePoints: 2,
    hexQ: origin.startingHex.q,
    hexR: origin.startingHex.r,
    hexZ: origin.startingHex.z,
    presenceMode: 'ONLINE',
    attributes: attrs,
    vitals: {
      hpCurrent: vitals.hpMax,
      hpMax: vitals.hpMax,
      staminaCurrent: vitals.staminaMax,
      staminaMax: vitals.staminaMax,
      manaCurrent: vitals.manaMax,
      manaMax: vitals.manaMax,
      hungerCurrent: 100,
      hungerMax: 100,
      thirstCurrent: 100,
      thirstMax: 100,
      fatigueCurrent: 0,
      fatigueMax: 100,
      carryCapacityKg: vitals.carryCapacityKg,
      starterKitWeightKg: 4.2,
      baseDodgeRating: vitals.baseDodgeRating,
      baseDetectionRadius: vitals.baseDetectionRadius,
      curseResistanceBase: vitals.curseResistanceBase,
      companionSlots: vitals.companionSlots,
    },
    starterKit: [...origin.starterKit],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function createSilentAudioDeck(): AudioDeckHandle {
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
