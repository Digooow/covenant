import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CHARACTER_HOLOGRAM_MOUNTER } from '../../core/engine-ports/avatar-stage.port';
import { AuthStore } from '../../core/stores/auth.store';
import { QualityStore } from '../../core/stores/quality.store';
import {
  UNUSED_HOLOGRAM_MOUNTER_PROVIDER,
  createAccountFixture,
  createCharacterSheetFixture,
} from '../../testing/test-fixtures.spec-helper';
import { CharacterStudioPageComponent } from './character-studio-page.component';
import { CharacterBazaarStore } from './services/character-bazaar.store';
import { CharacterStudioStore } from './services/character-studio.store';

describe('CharacterStudioPageComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CharacterStudioPageComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        UNUSED_HOLOGRAM_MOUNTER_PROVIDER,
      ],
    }).compileComponents();
  });

  it('supports 2 body models, visitor preview with level-less skill training, and Bazaar commission simulator', () => {
    const fixture = TestBed.createComponent(CharacterStudioPageComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.studio-floating-brand__title')?.textContent).toContain(
      'Criação de Personagem',
    );
    expect(compiled.querySelector('.studio-floating-brand__seal')?.tagName.toLowerCase()).toBe(
      'svg',
    );
    expect(compiled.querySelectorAll('.creator-model-card:not(.creator-hero-card)')).toHaveLength(
      2,
    );
    expect(compiled.querySelectorAll('.creator-origin-card')).toHaveLength(3);
    expect(compiled.querySelectorAll('.creator-attr-row')).toHaveLength(7);
    expect(compiled.querySelector('.creator-underline-input')).not.toBeNull();
    expect(compiled.querySelector('.creator-orbit-controls')).toBeNull();
    expect(compiled.querySelector('.creator-back-btn')?.textContent).toContain('Voltar');
    expect(compiled.querySelector('.creator-submit-btn')?.textContent).toContain(
      'Criar Personagem',
    );
    expect(compiled.querySelector('cov-character-radar-chart')).toBeNull();
    expect(compiled.querySelector('.audio-quick-trigger')?.textContent).toContain(
      'Ao minimizar: Parar',
    );

    const store = TestBed.inject(CharacterStudioStore);
    store.setDraftName('Lyra Brisa');
    store.setDraftOrigin('harbor');
    store.setDraftBodyModel('female');
    store.openVisitorPreview();
    fixture.detectChanges();

    expect(compiled.querySelector('.sheet-preview-banner')?.textContent).toContain('Prévia');
    expect(compiled.querySelector('cov-character-radar-chart')).not.toBeNull();
    expect(compiled.querySelector('.paths-tabs')).not.toBeNull();
    expect(compiled.querySelector('.char-portrait__name')?.textContent).toContain('Lyra Brisa');
    expect(compiled.querySelector('.char-portrait__origin')?.textContent).toContain('Aventureira');

    const initialPhysique = store.activeEffectiveAttributes().physique;
    for (let i = 0; i < 15; i += 1) {
      store.trainSkill('mastery_excalibur');
    }
    fixture.detectChanges();

    expect(store.activeEffectiveAttributes().physique).toBeGreaterThan(initialPhysique);
    expect(store.activeEmergentArchetype().key).toBe('duelist');
    expect(compiled.querySelector('.practice-feed')?.textContent).toContain('Excalibur');

    store.openBazaarTab();
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.bazaar-card').length).toBeGreaterThanOrEqual(4);

    const bazaarStore = TestBed.inject(CharacterBazaarStore);
    bazaarStore.listActiveCharacter(10_000);
    fixture.detectChanges();
    expect(compiled.querySelector('.bazaar-feedback')?.textContent).toContain('taxa 8% = 800');

    const auth = TestBed.inject(AuthStore);
    store.submitCreate();
    expect(auth.visitorPrompt()?.targetRoute).toBe('/personagem');
    expect(store.draftName()).toBe('Lyra Brisa');
    expect(store.draftOriginKey()).toBe('harbor');
  });

  it('handles loading, error+retry, creation, and atomic attribute allocation when authenticated', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture(),
    });

    const fixture = TestBed.createComponent(CharacterStudioPageComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    const listReqFail = httpMock.expectOne('/api/v1/characters?limit=20&offset=0');
    expect(compiled.querySelector('.studio-skeleton')).not.toBeNull();
    listReqFail.flush({ message: 'Falha temporária' }, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();

    expect(compiled.querySelector('.studio-state__msg')?.textContent).toContain('Falha temporária');
    (compiled.querySelector('.studio-state button') as HTMLButtonElement).click();
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/characters?limit=20&offset=0').flush({
      items: [],
      total: 0,
      limit: 20,
      offset: 0,
    });
    fixture.detectChanges();

    const store = TestBed.inject(CharacterStudioStore);
    store.setDraftName('Kael Norte');
    store.submitCreate();
    fixture.detectChanges();

    const createReq = httpMock.expectOne('/api/v1/characters');
    expect(createReq.request.method).toBe('POST');
    const createdSheet = createCharacterSheetFixture();
    createReq.flush(createdSheet);
    fixture.detectChanges();

    expect(compiled.querySelector('.sheet-hero')).not.toBeNull();
    expect(compiled.querySelector('.char-portrait__name')?.textContent).toContain('Kael Norte');

    const plusBtn = compiled.querySelector(
      'button[aria-label="Adicionar ponto em Físico"]',
    ) as HTMLButtonElement;
    plusBtn.click();
    fixture.detectChanges();

    const confirmBtn = Array.from(compiled.querySelectorAll('.sheet-alloc-actions button')).find(
      (btn) => btn.textContent?.includes('Confirmar Alocação'),
    ) as HTMLButtonElement;
    confirmBtn.click();
    fixture.detectChanges();

    const allocReq = httpMock.expectOne(
      `/api/v1/characters/${createdSheet.id}/attributes/allocate`,
    );
    expect(allocReq.request.method).toBe('POST');
    allocReq.flush(
      createCharacterSheetFixture({
        availableAttributePoints: 1,
        attributes: {
          ...createdSheet.attributes,
          physique: createdSheet.attributes.physique + 1,
        },
      }),
    );
    fixture.detectChanges();

    expect(compiled.querySelector('.sheet-card__head .cov-badge')?.textContent).toContain(
      'Pontos livres: 1',
    );
  });

  it('syncs the modular look and originKey with the Babylon controller after async mounting', async () => {
    const setLook = vi.fn();
    const setOriginKey = vi.fn();
    const mockController = {
      setLook,
      setOriginKey,
      selectAnimation: vi.fn(),
      setAutoRotate: vi.fn(),
      setReducedMotion: vi.fn(),
      nudgeOrbit: vi.fn(),
      resetCamera: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [CharacterStudioPageComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: CHARACTER_HOLOGRAM_MOUNTER,
          useValue: () => Promise.resolve(() => mockController),
        },
      ],
    }).compileComponents();

    const quality = TestBed.inject(QualityStore);
    vi.spyOn(quality, 'tier').mockReturnValue('balanced');
    vi.spyOn(quality, 'profile').mockReturnValue({
      ...quality.profile(),
      tier: 'balanced',
      webgl2Supported: true,
    });

    const fixture = TestBed.createComponent(CharacterStudioPageComponent);
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    (
      Array.from(compiled.querySelectorAll('.creator-model-card')).find((el) =>
        el.textContent?.includes('Aventureira'),
      ) as HTMLButtonElement
    ).click();
    (
      Array.from(compiled.querySelectorAll('.creator-origin-card')).find((el) =>
        el.textContent?.includes('Aprendiz de Porto'),
      ) as HTMLButtonElement
    ).click();
    (compiled.querySelector('[aria-label="Pele Bronze"]') as HTMLButtonElement).click();
    (compiled.querySelector('[aria-label="Próximo cabelo"]') as HTMLButtonElement).click();
    (compiled.querySelector('[aria-label="Cabelo Cobre"]') as HTMLButtonElement).click();
    (compiled.querySelector('[aria-label="Próximo traje"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(setLook).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bodyModel: 'female',
        skinTone: 'bronze',
        hairStyle: 'long',
        hairColor: 'copper',
        outfitStyle: 'cloak',
      }),
    );
    expect(setOriginKey).toHaveBeenCalledWith('harbor');
    expect(compiled.querySelector('.appearance__value')?.textContent).toContain('Longo');

    (
      Array.from(compiled.querySelectorAll('.creator-hero-card')).find((el) =>
        el.textContent?.includes('Mulher A'),
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(setLook).toHaveBeenLastCalledWith(expect.objectContaining({ heroModel: 'mulher-a' }));
    expect(compiled.querySelector('[aria-label="Pele Bronze"]')).toBeNull();
    expect(compiled.querySelector('.appearance__value')?.textContent).toContain('Longo');
    expect(setLook).toHaveBeenLastCalledWith(
      expect.objectContaining({ heroModel: 'mulher-a', outfitStyle: 'original' }),
    );
    expect(compiled.textContent).toContain('Original do modelo');

    TestBed.inject(CharacterStudioStore).setDraftBodyModel('male');
    TestBed.inject(CharacterStudioStore).setDraftHeroModel('aventureiro-a');
    fixture.detectChanges();
    expect(compiled.querySelector('[aria-label="Cabelo anterior"]')).toBeNull();
  });
});
