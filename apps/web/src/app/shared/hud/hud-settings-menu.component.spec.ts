import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { MUSIC_TRACK_GROUPS, MUSIC_TRACKS } from '@covenant/shared';
import { AUDIO_ELEMENT_FACTORY, type AudioDeckHandle } from '../../core/audio/music-player.service';
import { AudioStore } from '../../core/stores/audio.store';
import { GameAudioDirectorStore } from '../../core/stores/game-audio-director.store';
import { ScenarioStore } from '../../core/stores/scenario.store';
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

  it('lista o modo adaptativo e todas as faixas do catálogo no seletor', () => {
    const { root } = render();
    const select = root.querySelector('#cov-music-track') as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.options).toHaveLength(MUSIC_TRACKS.length + 1);
    expect(select.options[0]?.textContent?.trim()).toBe('Adaptativa (Oficial)');
    const optgroups = Array.from(select.querySelectorAll('optgroup'));
    expect(optgroups).toHaveLength(MUSIC_TRACK_GROUPS.length);
    expect(optgroups.some((group) => group.label === 'Cavernas, Submundo & Inferno')).toBe(true);
  });

  it('troca a música pelo seletor, pelo botão de próxima faixa e volta ao adaptativo', () => {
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
    buttons.find((btn) => btn.textContent?.includes('Trocar faixa'))?.click();
    fixture.detectChanges();
    expect(director.musicSelection()).toBe('covenant-reigns');

    buttons.find((btn) => btn.textContent?.trim() === 'Adaptativa')?.click();
    fixture.detectChanges();
    expect(director.musicSelection()).toBe('adaptive');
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
    expect(lockToggle.getAttribute('aria-pressed')).toBe('true');
    expect(scenarioStore.resolveEffectiveScenarioId()).toBe('portal');
    expect(director.activeTrack().id).toBe('hub-ascent');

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
  });
});
