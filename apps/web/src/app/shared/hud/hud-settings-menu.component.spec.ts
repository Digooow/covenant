import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MUSIC_TRACKS, MUSIC_TRACK_OPTGROUPS } from '@covenant/shared';
import { AUDIO_ELEMENT_FACTORY, type AudioDeckHandle } from '../../core/audio/music-player.service';
import { ApiCreditsStore } from '../../core/stores/api-credits.store';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { PrivacyConsentStore } from '../../core/stores/privacy-consent.store';
import { ScenarioStore } from '../../core/stores/scenario.store';
import { WorldPerfStore } from '../../core/stores/world-perf.store';
import { resetBrowserPreferencesState } from '../../testing/test-fixtures.spec-helper';
import { HudSettingsMenuComponent } from './hud-settings-menu.component';

@Component({ selector: 'cov-test-route-stub', template: '' })
class TestRouteStubComponent {}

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

describe('HudSettingsMenuComponent · Trilha Sonora', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [HudSettingsMenuComponent],
      providers: [
        provideRouter([{ path: '**', component: TestRouteStubComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AUDIO_ELEMENT_FACTORY, useValue: createSilentDeck },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  function render() {
    const fixture = TestBed.createComponent(HudSettingsMenuComponent);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }

  it('lista todas as faixas únicas do catálogo agrupadas por categoria e subcategoria sem Adaptativa', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/inicio');
    const { root } = render();
    const select = root.querySelector('#cov-music-track') as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.options).toHaveLength(MUSIC_TRACKS.length);
    const optionTexts = Array.from(select.options).map((opt) => opt.textContent?.trim());
    expect(optionTexts.some((text) => text?.includes('Adaptativa'))).toBe(false);
    expect(select.value).toBe('hub-ascent');
    const optgroups = Array.from(select.querySelectorAll('optgroup'));
    expect(optgroups).toHaveLength(MUSIC_TRACK_OPTGROUPS.length);
    expect(
      optgroups.some(
        (group) => group.label === 'Chilling · Cavernas & Submundo — Cavernas & Câmara Sombria',
      ),
    ).toBe(true);
    const adventureGroup = optgroups.find(
      (group) =>
        group.label === 'Chilling · Regiões & Aventura — Aventura, Tela de Espera & Preparação',
    );
    expect(adventureGroup?.textContent).toContain('A Blade Upon the Threshold');
    const battleOptgroups = optgroups.filter((group) => group.label.startsWith('Batalha & Fúria'));
    expect(
      battleOptgroups.some((group) => group.textContent?.includes('A Blade Upon the Threshold')),
    ).toBe(false);
    const cityGroup = optgroups.find((group) => group.label.includes('Cidades & Mercados'));
    expect(cityGroup?.textContent).not.toContain('A Blade Upon the Threshold');
  });

  it('permite abrir o Player Personalizado e bloquear a faixa atual na lista', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/mundo');
    const { fixture, root } = render();
    const director = TestBed.inject(GameAudioDirectorStore);
    director.enterCity('porto-alvor');
    fixture.detectChanges();
    expect(director.activeTrack().id).toBe('city-orchard-bells');

    const buttons = Array.from(
      root.querySelectorAll('#cov-settings-popover .hud-settings-option'),
    ) as HTMLButtonElement[];
    buttons.find((btn) => btn.textContent?.includes('Nunca tocar esta'))?.click();
    fixture.detectChanges();
    expect(director.activeTrack().id).not.toBe('city-orchard-bells');
    expect(director.activeTrack().pool).toBe('chilling');

    buttons.find((btn) => btn.textContent?.includes('Player & Listas'))?.click();
    fixture.detectChanges();
    expect(director.playerDialogOpen()).toBe(true);
  });

  it('troca a música pelo seletor, alterna entre repetir e trocar ao fim e volta ao modo por tela', () => {
    const { fixture, root } = render();
    const director = TestBed.inject(GameAudioDirectorStore);
    const select = root.querySelector('#cov-music-track') as HTMLSelectElement;

    select.value = 'gods-complain';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(director.musicSelection()).toBe('gods-complain');
    expect(director.activeTrack().id).toBe('gods-complain');
    expect(root.textContent).toContain('Tocando: Where the Gods Complain');

    const buttons = Array.from(
      root.querySelectorAll('#cov-settings-popover .hud-settings-option'),
    ) as HTMLButtonElement[];
    expect(buttons.some((btn) => btn.textContent?.trim() === 'Adaptativa')).toBe(false);

    buttons.find((btn) => btn.textContent?.includes('Trocar faixa'))?.click();
    fixture.detectChanges();
    expect(director.musicSelection()).toBe('covenant-reigns');
    expect(select.value).toBe('covenant-reigns');

    const endBehaviorBtn = buttons.find((btn) => btn.textContent?.includes('Ao fim:')) as
      HTMLButtonElement | undefined;
    expect(endBehaviorBtn?.textContent?.trim()).toBe('Ao fim: Repetir');
    expect(endBehaviorBtn?.getAttribute('aria-pressed')).toBe('false');

    endBehaviorBtn?.click();
    fixture.detectChanges();
    expect(director.musicEndBehavior()).toBe('advance');
    expect(endBehaviorBtn?.textContent?.trim()).toBe('Ao fim: Trocar');
    expect(endBehaviorBtn?.getAttribute('aria-pressed')).toBe('true');

    const lockToggle = Array.from(
      root.querySelectorAll('#cov-settings-popover .hud-settings-toggle'),
    ).find((btn) =>
      btn.textContent?.includes('Travar fundo e música por tela'),
    ) as HTMLButtonElement;
    lockToggle.click();
    fixture.detectChanges();
    expect(director.musicSelection()).toBe('adaptive');
    expect(director.musicEndBehavior()).toBe('repeat');
  });

  it('desabilita o seletor quando a música está desligada', () => {
    const { fixture, root } = render();
    TestBed.inject(AudioStore).setMusicEnabled(false);
    fixture.detectChanges();
    const select = root.querySelector('#cov-music-track') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
  });

  it('permite escolher entre Parar, Diminuir e Continuar quando o jogo é minimizado', () => {
    const { fixture, root } = render();
    const audio = TestBed.inject(AudioStore);
    const musicFieldset = Array.from(root.querySelectorAll('fieldset.hud-settings-subgroup')).find(
      (fs) => fs.querySelector('legend')?.textContent?.includes('Música quando minimizado'),
    );
    expect(musicFieldset).toBeDefined();

    const modeButtons = Array.from(
      musicFieldset?.querySelectorAll('button.hud-settings-option') ?? [],
    ) as HTMLButtonElement[];
    expect(modeButtons.map((btn) => btn.textContent?.trim())).toEqual([
      'Parar',
      'Diminuir',
      'Continuar',
    ]);

    modeButtons[1]?.click();
    fixture.detectChanges();
    expect(audio.backgroundMusicMode()).toBe('low');
    expect(root.textContent).toContain('diminui para 25%');

    modeButtons[2]?.click();
    fixture.detectChanges();
    expect(audio.backgroundMusicMode()).toBe('keep');
    expect(root.textContent).toContain('continua no mesmo volume');

    modeButtons[0]?.click();
    fixture.detectChanges();
    expect(audio.backgroundMusicMode()).toBe('off');
    expect(root.textContent).toContain('música para.');
  });

  it('remove botão repetido da grade e sincroniza cenário e música por tela com o seletor de trava', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/inicio');
    const { fixture, root } = render();
    const scenarioStore = TestBed.inject(ScenarioStore);
    const director = TestBed.inject(GameAudioDirectorStore);

    const scenarioLabels = Array.from(
      root.querySelectorAll(
        '#cov-settings-popover section[aria-labelledby="cov-settings-scenario-heading"] .hud-settings-option',
      ),
    ).map((btn) => btn.textContent?.trim());
    expect(scenarioLabels).toEqual([
      'Terraço do Portal',
      'Mirante da Cidadela',
      'Pavilhão da Forja',
      'Vale de Aurel',
      'Cidadela Costeira',
      'Porto ao Crepúsculo',
    ]);

    const lockToggle = Array.from(
      root.querySelectorAll('#cov-settings-popover .hud-settings-toggle'),
    ).find((btn) =>
      btn.textContent?.includes('Travar fundo e música por tela'),
    ) as HTMLButtonElement;
    const select = root.querySelector('#cov-music-track') as HTMLSelectElement;
    expect(lockToggle.getAttribute('aria-pressed')).toBe('true');
    expect(scenarioStore.resolveEffectiveScenarioId()).toBe('portal');
    expect(director.activeTrack().id).toBe('hub-ascent');
    expect(select.value).toBe('hub-ascent');

    lockToggle.click();
    fixture.detectChanges();
    expect(lockToggle.getAttribute('aria-pressed')).toBe('false');
    expect(scenarioStore.activeScenario()).toBe('portal');
    expect(director.musicSelection()).toBe('hub-ascent');

    await router.navigateByUrl('/mundo');
    fixture.detectChanges();
    expect(scenarioStore.resolveEffectiveScenarioId()).toBe('portal');
    expect(director.activeTrack().id).toBe('hub-ascent');

    lockToggle.click();
    fixture.detectChanges();
    expect(lockToggle.getAttribute('aria-pressed')).toBe('true');
    expect(scenarioStore.activeScenario()).toBe('contextual');
    expect(scenarioStore.resolveEffectiveScenarioId()).toBe('vale');
    expect(director.musicSelection()).toBe('adaptive');
    expect(director.activeTrack().id).toBe('meadow-morning');
    expect(select.value).toBe('meadow-morning');
  });

  it('abre Cookies & LGPD e Créditos & Engines dentro de Configurações', () => {
    const { root } = render();
    const privacy = TestBed.inject(PrivacyConsentStore);
    const credits = TestBed.inject(ApiCreditsStore);
    const toggles = Array.from(
      root.querySelectorAll('#cov-settings-popover .hud-settings-toggle'),
    ) as HTMLButtonElement[];

    toggles.find((btn) => btn.textContent?.includes('Cookies & LGPD'))?.click();
    expect(privacy.dialogOpen()).toBe(true);

    toggles.find((btn) => btn.textContent?.includes('Créditos & Engines'))?.click();
    expect(credits.dialogOpen()).toBe(true);

    const worldPerf = TestBed.inject(WorldPerfStore);
    expect(worldPerf.visible()).toBe(false);
    toggles.find((btn) => btn.textContent?.includes('Diagnóstico (PerfHUD'))?.click();
    expect(worldPerf.visible()).toBe(true);
    worldPerf.close();
  });
});
