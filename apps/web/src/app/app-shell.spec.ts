import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { AUDIO_ELEMENT_FACTORY } from './core/audio/music-player.service';
import { AUTH_ACCESS_POLICY } from './core/config/auth-access-policy';
import { ApiCreditsStore } from './core/stores/api-credits.store';
import { AudioStore } from './core/stores/audio.store';
import { AuthStore } from './core/stores/auth.store';
import { PrivacyConsentStore } from './core/stores/privacy-consent.store';
import { QualityStore } from './core/stores/quality.store';
import { ScenarioStore } from './core/stores/scenario.store';
import { TitleScreenComponent } from './features/title-screen/title-screen.component';
import { UnderConstructionComponent } from './features/under-construction/under-construction.component';
import {
  createAccountFixture,
  createCharacterSheetFixture,
  createSilentAudioDeck,
  flushInitialRequests,
  resetBrowserPreferencesState,
} from './testing/test-fixtures.spec-helper';

function mountShellApp() {
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  flushInitialRequests(TestBed.inject(HttpTestingController));
  return fixture;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('Covenant Shell', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('renders Start Screen without HUD topbar on / and mounts HUD on /inicio', async () => {
    const router = TestBed.inject(Router);
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    flushInitialRequests(httpMock);

    await router.navigateByUrl('/');
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.hud-topbar')).toBeNull();
    expect(compiled.querySelector('#btn-iniciar-jogo')?.textContent).toContain('Iniciar Aventura');
    expect(compiled.querySelector('.audio-quick-trigger')?.textContent).toContain(
      'Ao minimizar: Parar',
    );

    await router.navigateByUrl('/inicio');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('.hud-topbar')).not.toBeNull();
    expect(compiled.querySelector('.hud-brand')?.getAttribute('href')).toBe('/inicio');
    const brandLogo = compiled.querySelector('.hud-brand__logo');
    expect(brandLogo?.getAttribute('src')).toBe('/assets/brand/logo-covenant.png');
    expect(brandLogo?.getAttribute('alt')).toBe('Covenant');

    const modulesPopover = compiled.querySelector('#cov-modules-popover') as HTMLElement;
    const settingsPopover = compiled.querySelector('#cov-settings-popover') as HTMLElement;
    expect(modulesPopover.classList.contains('is-open')).toBe(false);
    expect(modulesPopover.hasAttribute('inert')).toBe(true);
    expect(settingsPopover.classList.contains('is-open')).toBe(false);
    expect(settingsPopover.hasAttribute('inert')).toBe(true);

    const cloudBtn = compiled.querySelector('.hud-topbar__right .hud-pill--cloud');
    expect(cloudBtn).not.toBeNull();
    expect(cloudBtn?.textContent).toMatch(/Nuvem|Modo Offline/);

    const modulesTrigger = compiled.querySelector('.hud-modules-trigger') as HTMLButtonElement;
    modulesTrigger.click();
    fixture.detectChanges();

    expect(modulesPopover.classList.contains('is-open')).toBe(true);
    expect(modulesPopover.hasAttribute('inert')).toBe(false);
    expect(compiled.querySelectorAll('#cov-modules-popover .hud-menu-item')).toHaveLength(3);
    expect(
      compiled.querySelectorAll('#cov-modules-popover .hud-menu-list button.hud-menu-item--locked'),
    ).toHaveLength(2);

    const lockedButtons = compiled.querySelectorAll('button.hud-menu-item--locked');
    expect(lockedButtons).toHaveLength(5);
    expect(lockedButtons[0]?.getAttribute('aria-disabled')).toBe('true');
    expect(lockedButtons[2]?.textContent).toContain('Assistente Devkit MCP');

    const auth = TestBed.inject(AuthStore);
    (lockedButtons[0] as HTMLButtonElement).click();
    expect(auth.visitorPrompt()?.title).toBe('Mundo Vivo');
  });

  it('focuses #main-heading in place when activating the skip link and hides chrome on /personagem', async () => {
    const router = TestBed.inject(Router);
    const fixture = mountShellApp();

    await router.navigateByUrl('/personagem');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/personagem');
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.hud-topbar')).toBeNull();
    expect(compiled.querySelector('.app-footer')).toBeNull();
    const heading = compiled.querySelector('#main-heading') as HTMLHeadingElement;
    expect(heading).not.toBeNull();
    const skipLink = compiled.querySelector('a.skip-link') as HTMLAnchorElement;
    const focusSpy = vi.spyOn(heading, 'focus');
    skipLink.click();

    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('manages scenarios, auto-rotation, and hardware quality from the topbar Settings menu', async () => {
    const router = TestBed.inject(Router);
    const fixture = mountShellApp();
    await router.navigateByUrl('/inicio');
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const scenarioStore = TestBed.inject(ScenarioStore);
    const quality = TestBed.inject(QualityStore);

    const activeBackdrop = compiled.querySelector(
      'img.cenario-imagem.is-active',
    ) as HTMLImageElement | null;
    expect(activeBackdrop).not.toBeNull();
    expect(activeBackdrop?.getAttribute('data-cenario-id')).toBe('portal');
    expect(activeBackdrop?.getAttribute('src')).toMatch(
      /\/assets\/backgrounds\/covenant-portal-(1920|1280|portrait)\.webp$/,
    );

    const settingsTrigger = compiled.querySelector('.hud-settings-trigger') as HTMLButtonElement;
    settingsTrigger.click();
    fixture.detectChanges();

    const scenarioButtons = Array.from(
      compiled.querySelectorAll('#cov-settings-popover .hud-settings-option'),
    ) as HTMLButtonElement[];
    expect(scenarioButtons.some((btn) => btn.textContent?.trim() === 'Por Tela (Oficial)')).toBe(
      false,
    );
    scenarioButtons.find((btn) => btn.textContent?.trim() === 'Cidadela Costeira')?.click();
    fixture.detectChanges();
    expect(scenarioStore.activeScenario()).toBe('cidadela');
    expect(scenarioStore.autoEnabled()).toBe(false);
    const cidadelaBackdrop = compiled.querySelector(
      'img.cenario-imagem.is-active',
    ) as HTMLImageElement | null;
    expect(cidadelaBackdrop?.getAttribute('data-cenario-id')).toBe('cidadela');
    expect(cidadelaBackdrop?.getAttribute('src')).toMatch(
      /\/assets\/backgrounds\/covenant-cidadela-costeira-(1920|1280|portrait)\.webp$/,
    );

    const toggles = Array.from(
      compiled.querySelectorAll('#cov-settings-popover .hud-settings-toggle'),
    ) as HTMLButtonElement[];
    toggles.find((btn) => btn.textContent?.includes('Rotação automática'))?.click();
    fixture.detectChanges();
    expect(scenarioStore.autoEnabled()).toBe(true);

    toggles.find((btn) => btn.textContent?.includes('Travar fundo e música por tela'))?.click();
    fixture.detectChanges();
    expect(scenarioStore.activeScenario()).toBe('contextual');

    scenarioButtons.find((btn) => btn.textContent?.trim() === 'Lite')?.click();
    fixture.detectChanges();
    expect(quality.tier()).toBe('lite');
  });

  it('keeps account panel and security/logout actions inside the right-side User menu', async () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);

    const fixture = mountShellApp();

    await router.navigateByUrl('/inicio');
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const ucFixture = TestBed.createComponent(UnderConstructionComponent);
    ucFixture.detectChanges();
    expect(ucFixture.nativeElement.querySelector('.uc-crest-mark')).not.toBeNull();

    const modulesTrigger = compiled.querySelector('.hud-modules-trigger') as HTMLButtonElement;
    modulesTrigger.click();
    fixture.detectChanges();

    const activeLinks = compiled.querySelectorAll(
      '#cov-modules-popover .hud-menu-utility.is-active',
    );
    expect(activeLinks).toHaveLength(1);
    expect(activeLinks[0]?.textContent).toContain('Tela Inicial');

    const auth = TestBed.inject(AuthStore);
    const lockedCombat = compiled.querySelectorAll(
      'button.hud-menu-item--locked',
    )[1] as HTMLButtonElement;
    lockedCombat.click();
    expect(auth.visitorPrompt()?.targetRoute).toBe('/combate');

    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ emailVerifiedAt: new Date().toISOString() }),
    });
    await fixture.whenStable();
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/characters?limit=20&offset=0').flush({
      items: [
        createCharacterSheetFixture({ name: 'Arka Exorzi' }),
        createCharacterSheetFixture({
          id: '770e8400-e29b-41d4-a716-446655440000',
          name: 'Lia Bruma',
        }),
      ],
      total: 2,
      limit: 20,
      offset: 0,
    });
    fixture.detectChanges();

    expect(router.url).toBe('/combate');
    expect(compiled.querySelector('h1#main-heading')?.textContent).toContain('Arena & Guildas');
    expect(compiled.querySelector('.uc-plaque-name')?.textContent).toContain('Cidadela do Pacto');

    const rightControls = compiled.querySelector('.hud-topbar__right');
    const userTrigger = rightControls?.querySelector('.hud-pill--account') as HTMLButtonElement;
    expect(userTrigger.textContent).toContain('Arka Exorzi');
    expect(userTrigger.textContent).toContain('Conta: KaelNorte');
    expect(userTrigger.textContent).not.toContain('PLAYER');

    userTrigger.click();
    fixture.detectChanges();

    const userPopover = compiled.querySelector('#cov-user-popover');
    const rosterItems = Array.from(
      compiled.querySelectorAll('#cov-user-popover .hud-user-roster__item'),
    ) as HTMLButtonElement[];
    expect(
      rosterItems.map((item) => item.querySelector('.hud-user-roster__name')?.textContent?.trim()),
    ).toEqual(['Arka Exorzi', 'Lia Bruma']);
    expect(rosterItems[0]?.querySelector('.hud-user-roster__badge')?.textContent).toContain(
      'Ativo',
    );
    expect(userPopover?.textContent).toContain('+ Criar Personagem');
    rosterItems[1]?.click();
    fixture.detectChanges();
    expect(userTrigger.textContent).toContain('Lia Bruma');
    expect(globalThis.localStorage.getItem('covenant_active_character')).toBe(
      '770e8400-e29b-41d4-a716-446655440000',
    );
    userTrigger.click();
    fixture.detectChanges();
    expect(userPopover?.textContent).toContain('Segurança, 2FA & Dados da Conta');
    expect(userPopover?.textContent).toContain('Sair da conta');
  });

  it('renders compact footer with Credits & Engines and Cookies & LGPD dialogs', async () => {
    const fixture = mountShellApp();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const footer = compiled.querySelector('.app-footer');
    expect(footer).not.toBeNull();
    const footerText = footer?.textContent ?? '';
    expect(footerText).not.toContain('Atlas Vivo');
    expect(footerText).not.toContain('100% Autoral');

    const footerButtons = Array.from(
      compiled.querySelectorAll('.app-footer__link'),
    ) as HTMLButtonElement[];
    const creditsBtn = footerButtons.find((btn) => btn.textContent?.includes('Créditos & Engines'));
    const cookiesBtn = footerButtons.find((btn) => btn.textContent?.includes('Cookies & LGPD'));
    expect(creditsBtn).toBeDefined();
    expect(cookiesBtn).toBeDefined();

    creditsBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const apiCredits = TestBed.inject(ApiCreditsStore);
    expect(apiCredits.dialogOpen()).toBe(true);
    const dialogText = compiled.querySelector('.credits-dialog')?.textContent ?? '';
    expect(dialogText).toContain('Babylon.js');
    expect(dialogText).toContain('Havok Physics WASM');
    expect(dialogText).toContain('LangChain / LangGraph');

    apiCredits.closeDialog();
    cookiesBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const privacy = TestBed.inject(PrivacyConsentStore);
    expect(privacy.dialogOpen()).toBe(true);
  });

  it('shows Google OAuth in login and register modes and targets field errors cleanly in VisitorLockDialog', async () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = mountShellApp();

    const auth = TestBed.inject(AuthStore);
    auth.requestAccountAccess('Conta Covenant', 'Teste Google e validação.');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const dialog = compiled.querySelector('dialog.visitor-dialog') as HTMLDialogElement;
    expect(dialog.classList.contains('cov-dialog')).toBe(true);
    expect(dialog.querySelector('cov-crest-mark')).not.toBeNull();
    expect(dialog.querySelector('.cov-divider')).not.toBeNull();
    expect(dialog.querySelector('.cov-panel-secondary.auth-panel')).not.toBeNull();
    expect(dialog.textContent).toContain('Entrar com Google');
    expect(dialog.querySelector('#cov-auth-google-hint')).not.toBeNull();

    const passwordLoginInput = dialog.querySelector('#cov-auth-password') as HTMLInputElement;
    const pwdToggle = dialog.querySelector('.auth-pwd-toggle') as HTMLButtonElement;
    expect(passwordLoginInput.type).toBe('password');
    expect(pwdToggle.getAttribute('aria-pressed')).toBe('false');
    pwdToggle.click();
    fixture.detectChanges();
    expect(passwordLoginInput.type).toBe('text');
    expect(pwdToggle.getAttribute('aria-pressed')).toBe('true');

    const tabs = Array.from(dialog.querySelectorAll('.auth-tabs__btn')) as HTMLButtonElement[];
    const registerTab = tabs.find((btn) => btn.textContent?.includes('Criar Conta'));
    registerTab?.click();
    fixture.detectChanges();

    expect(dialog.textContent).toContain('Criar conta com Google');
    expect((dialog.querySelector('#cov-auth-password') as HTMLInputElement).type).toBe('password');

    const usernameInput = dialog.querySelector('#cov-auth-player-name') as HTMLInputElement;
    const emailInput = dialog.querySelector('#cov-auth-email') as HTMLInputElement;
    const passwordInput = dialog.querySelector('#cov-auth-password') as HTMLInputElement;
    expect(usernameInput.getAttribute('autocomplete')).toBe('nickname');
    expect(emailInput.getAttribute('autocomplete')).toBe('username');

    setInputValue(usernameInput, 'Arka  Exorzi');
    setInputValue(emailInput, 'arka@covenant.dev');
    setInputValue(passwordInput, 'Forte!@#2026$%');
    (dialog.querySelector('form.auth-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(dialog.querySelector('#cov-auth-error')?.textContent).toContain('Nome de jogador');
    expect(usernameInput.getAttribute('aria-invalid')).toBe('true');
    expect(passwordInput.getAttribute('aria-invalid')).toBe('false');

    setInputValue(usernameInput, 'Arka Exorzi');
    (dialog.querySelector('form.auth-form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(dialog.querySelector('#cov-auth-error')).toBeNull();
    const registerReq = httpMock.expectOne('/api/v1/auth/register');
    expect(registerReq.request.body).toEqual({
      username: 'Arka Exorzi',
      email: 'arka@covenant.dev',
      password: 'Forte!@#2026$%',
    });
    registerReq.flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture({ username: 'Arka Exorzi', email: 'arka@covenant.dev' }),
    });
    fixture.detectChanges();
  });

  it('unlocks all Hub & HUD module routes without login locks when dev policy is active', async () => {
    TestBed.resetTestingModule();
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUTH_ACCESS_POLICY, useValue: { unlockGameFeaturesWithoutLogin: true } },
      ],
    }).compileComponents();

    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    flushInitialRequests(TestBed.inject(HttpTestingController));

    await router.navigateByUrl('/combate');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/combate');
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1#main-heading')?.textContent).toContain('Arena & Guildas');
    expect(compiled.querySelectorAll('button.hud-menu-item--locked')).toHaveLength(0);
  });

  it('allows toggling minimize music mode (Parar / Diminuir / Continuar) directly from the Title Screen', () => {
    TestBed.resetTestingModule();
    resetBrowserPreferencesState();
    TestBed.configureTestingModule({
      imports: [TitleScreenComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUDIO_ELEMENT_FACTORY, useValue: createSilentAudioDeck },
      ],
    });
    const fixture = TestBed.createComponent(TitleScreenComponent);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const audio = TestBed.inject(AudioStore);
    const trigger = compiled.querySelector('.audio-quick-trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('Ao minimizar: Parar');

    trigger.click();
    fixture.detectChanges();
    const musicFieldset = Array.from(
      compiled.querySelectorAll('#cov-audio-quick-popover fieldset.hud-settings-subgroup'),
    ).find((fs) => fs.querySelector('legend')?.textContent?.includes('Música quando minimizado'));
    const options = Array.from(
      musicFieldset?.querySelectorAll('button.hud-settings-option') ?? [],
    ) as HTMLButtonElement[];
    expect(options.map((btn) => btn.textContent?.trim())).toEqual([
      'Parar',
      'Diminuir',
      'Continuar',
    ]);

    options[2]?.click();
    fixture.detectChanges();
    expect(audio.backgroundMusicMode()).toBe('keep');
    expect(trigger.textContent).toContain('Ao minimizar: Continuar');
    expect(globalThis.localStorage.getItem('backgroundMusicMode')).toBe('keep');
  });
});
