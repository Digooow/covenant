import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { AuthStore } from '../../../core/stores/auth.store';
import { WorldFreeFlightStore } from '../free-flight/world-free-flight.store';
import { REAL_SKY } from '../services/world-sky-lab.model';
import { WorldSkyLabStore } from './world-sky-lab.store';
import { SKY_LAB_TOGGLE_CODE, WorldSkyLabHudComponent } from './world-sky-lab-hud.component';
import { fogPercentFor, visibilityForFog } from './world-sky-lab.options';

const NOW = Date.parse('2026-12-28T01:11:00Z');

function createPanel(isAdmin = true) {
  TestBed.configureTestingModule({
    providers: [
      WorldFreeFlightStore,
      WorldSkyLabStore,
      { provide: AuthStore, useValue: { isAdmin: signal(isAdmin) } },
    ],
  });
  const fixture = TestBed.createComponent(WorldSkyLabHudComponent);
  fixture.componentRef.setInput('layout', getWorldMapLayout(DEFAULT_WORLD_MAP_ID));
  fixture.componentRef.setInput('locate', () => ({ x: 0, z: 0 }));
  fixture.componentRef.setInput('heading', () => ({ cameraRad: Math.PI / 2, facingRad: 0 }));
  const root = fixture.nativeElement as HTMLElement;
  document.body.append(root);
  fixture.detectChanges();
  const click = (label: string) => {
    const button = [...root.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label,
    );
    expect(button, label).toBeDefined();
    button?.click();
    fixture.detectChanges();
  };
  const slide = (row: string, value: number) => {
    const field = [...root.querySelectorAll('label')].find((item) =>
      item.textContent?.trim().startsWith(row),
    );
    const input = field?.querySelector('input');
    expect(input, row).toBeTruthy();
    if (!input) return;
    input.value = String(value);
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  return { fixture, root, click, slide, panel: fixture.componentInstance };
}

describe('WorldSkyLabHudComponent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('fica escondido para jogadores comuns', () => {
    const { fixture, root, panel } = createPanel(false);
    panel.onKeydown(new KeyboardEvent('keydown', { code: SKY_LAB_TOGGLE_CODE }));
    fixture.detectChanges();
    expect(root.querySelector('button')).toBeNull();
    expect(panel.open()).toBe(false);
    fixture.destroy();
  });

  it('fechado não tem relógio; aberto com T mostra a hora do lugar', () => {
    const { fixture, root, panel } = createPanel();
    expect(vi.getTimerCount()).toBe(0);
    const key = new KeyboardEvent('keydown', { code: SKY_LAB_TOGGLE_CODE, cancelable: true });
    panel.onKeydown(key);
    fixture.detectChanges();
    expect(key.defaultPrevented).toBe(true);
    expect(root.querySelector('section')?.textContent).toContain('22:11');
    vi.advanceTimersByTime(60_000);
    fixture.detectChanges();
    expect(panel.clockText()).toBe('22:12');
    panel.onKeydown(new KeyboardEvent('keydown', { code: SKY_LAB_TOGGLE_CODE }));
    fixture.detectChanges();
    expect(root.querySelector('section')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    fixture.destroy();
  });

  it('muda a hora pela barra e pelos botões, e volta para agora', () => {
    const { fixture, click, slide, panel } = createPanel();
    click('Céu');
    slide('Hora', 12 * 60);
    expect(panel.clockText()).toBe('12:00');
    expect(panel.lab.read().clockOffsetMs).toBe(Date.parse('2026-12-27T15:00:00Z') - NOW);
    click('Pôr do sol');
    expect(panel.clock().minutes).toBeGreaterThan(18 * 60);
    expect(panel.clock().minutes).toBeLessThan(20 * 60);
    click('Agora');
    expect(panel.lab.read().clockOffsetMs).toBe(0);
    fixture.destroy();
  });

  it('escolhe um clima, ajusta os números dele e volta ao real', () => {
    const { fixture, root, click, slide, panel } = createPanel();
    click('Céu');
    expect(root.textContent).not.toContain('Nuvens baixas');
    click('Chuva');
    slide('Nuvens baixas', 40);
    slide('Vento', 72);
    slide('Vento sopra para', 270);
    slide('Neblina', 100);
    expect(panel.lab.read().weather).toMatchObject({
      condition: 'rain',
      cloudLow: 0.4,
      windSpeedMps: 20,
      windToDeg: 270,
      visibilityM: 50,
    });
    expect(root.textContent).toContain('oeste');
    click('Voltar ao real');
    expect(panel.lab.read()).toBe(REAL_SKY);
    expect(panel.lab.testing()).toBe(false);
    fixture.destroy();
  });

  it('muda data, estação e lua, e liga tornado e gelo', () => {
    const { fixture, root, click, panel } = createPanel();
    click('Céu');
    const date = root.querySelector<HTMLInputElement>('input[type=date]');
    if (date) date.value = '2026-07-15';
    date?.dispatchEvent(new Event('change'));
    expect(panel.season()).toBe('winter');
    expect(panel.clockText()).toBe('22:11');
    click('Outono');
    expect(panel.season()).toBe('autumn');
    click('Cheia');
    expect(panel.moonPhase()).toBe('full');
    click('Tornado à frente');
    const spot = panel.lab.read().tornadoAt;
    expect(spot?.x).toBeCloseTo(1_500, 6);
    expect(spot?.z).toBeCloseTo(0, 6);
    click('Tornado à frente');
    expect(panel.lab.read().tornadoAt).toBeNull();
    click('Água congelada');
    expect(panel.lab.read().frozenWater).toBe(true);
    fixture.destroy();
  });

  it('fica ao lado do painel do voo quando está voando', () => {
    const { fixture, root, click, panel } = createPanel();
    click('Céu');
    panel.flight.toggle();
    fixture.detectChanges();
    expect(root.querySelector('.sky-lab--beside-flight')).not.toBeNull();
    fixture.destroy();
  });

  it('neblina em porcentagem vai e volta para metros de visibilidade', () => {
    expect(fogPercentFor(visibilityForFog(0))).toBe(0);
    expect(fogPercentFor(visibilityForFog(60))).toBe(60);
    expect(visibilityForFog(100)).toBe(50);
  });
});
