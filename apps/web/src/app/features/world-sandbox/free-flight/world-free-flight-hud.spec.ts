import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  DEFAULT_WORLD_MAP_ID,
  describeAtlasTerrain,
  getWorldMapLayout,
  hexCenter,
} from '@covenant/shared';
import { AuthStore } from '../../../core/stores/auth.store';
import { WorldSyncStore } from '../services/world-sync.store';
import { WorldCreatorToolsComponent } from './world-creator-tools.component';
import { WorldFreeFlightHudComponent } from './world-free-flight-hud.component';
import { FREE_FLIGHT_TOGGLE_CODE, WorldFreeFlightStore } from './world-free-flight.store';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const feet = { x: 120.4, y: 18.6, z: -80.2 };

function createHud(isAdmin: boolean) {
  const requestTeleport = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      WorldFreeFlightStore,
      { provide: PLATFORM_ID, useValue: 'server' },
      { provide: AuthStore, useValue: { isAdmin: signal(isAdmin) } },
      { provide: WorldSyncStore, useValue: { requestTeleport } },
    ],
  });
  const fixture = TestBed.createComponent(WorldFreeFlightHudComponent);
  fixture.componentRef.setInput('layout', layout);
  fixture.componentRef.setInput('locate', () => feet);
  document.body.append(fixture.nativeElement as HTMLElement);
  fixture.detectChanges();
  return { fixture, hud: fixture.componentInstance, requestTeleport };
}

function key(code: string, init: KeyboardEventInit = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', { code, cancelable: true, ...init });
}

describe('WorldFreeFlightHudComponent', () => {
  afterEach(() => vi.useRealTimers());

  it('fica escondido e não voa para jogadores comuns', () => {
    const { fixture, hud } = createHud(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
    hud.onKeydown(key(FREE_FLIGHT_TOGGLE_CODE));
    expect(hud.flight.active()).toBe(false);
    fixture.destroy();
  });

  it('decola com F, mostra a posição e pede pouso autoritativo ao soltar o voo', () => {
    const { fixture, hud, requestTeleport } = createHud(true);
    const takeOff = key(FREE_FLIGHT_TOGGLE_CODE);
    hud.onKeydown(takeOff);
    expect(takeOff.defaultPrevented).toBe(true);
    expect(hud.flight.active()).toBe(true);
    TestBed.tick();
    expect(hud.readout()).toMatchObject({ x: 120, y: 19, z: -80 });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Voo livre');

    hud.onKeydown(key(FREE_FLIGHT_TOGGLE_CODE, { ctrlKey: true }));
    expect(hud.flight.active()).toBe(true);
    hud.onKeydown(key(FREE_FLIGHT_TOGGLE_CODE));
    expect(hud.flight.active()).toBe(false);
    expect(requestTeleport).toHaveBeenCalledWith({ x: feet.x, z: feet.z });
    fixture.destroy();
  });

  it('não reage a teclas digitadas em campos de texto', () => {
    const { fixture, hud } = createHud(true);
    const input = document.createElement('input');
    document.body.append(input);
    const event = key(FREE_FLIGHT_TOGGLE_CODE);
    Object.defineProperty(event, 'target', { value: input });
    hud.onKeydown(event);
    input.remove();
    expect(hud.flight.active()).toBe(false);
    fixture.destroy();
  });

  it('teleporta por coordenadas, hexágono e bioma, avisando entrada inválida', () => {
    const { fixture, hud, requestTeleport } = createHud(true);
    const submit = () => new Event('submit', { cancelable: true });

    hud.teleportToCoordinates(submit(), '300', '-450');
    expect(requestTeleport).toHaveBeenLastCalledWith({ x: 300, z: -450 });
    hud.teleportToCoordinates(submit(), '', 'abc');
    expect(hud.notice()).toBe('Informe x e z em metros.');

    hud.teleportToHex(submit(), '12', '-7');
    expect(requestTeleport).toHaveBeenLastCalledWith(hexCenter(layout.hexRadiusM, 12, -7));
    hud.teleportToHex(submit(), '1', '');
    expect(hud.notice()).toBe('Informe a coluna e a linha do hexágono.');

    const here = describeAtlasTerrain(layout, feet);
    const biome = here.kind === 'land' ? here.biome : 'campo';
    requestTeleport.mockClear();
    hud.teleportToBiome(submit(), biome);
    expect(requestTeleport).toHaveBeenCalledTimes(1);
    hud.teleportToBiome(submit(), 'lava');
    expect(requestTeleport).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('pousa sozinho se a conta perder o acesso no meio do voo', () => {
    const isAdmin = signal(true);
    const requestTeleport = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        WorldFreeFlightStore,
        { provide: AuthStore, useValue: { isAdmin } },
        { provide: WorldSyncStore, useValue: { requestTeleport } },
      ],
    });
    const fixture = TestBed.createComponent(WorldFreeFlightHudComponent);
    fixture.componentRef.setInput('layout', layout);
    fixture.componentRef.setInput('locate', () => feet);
    fixture.detectChanges();
    fixture.componentInstance.toggle();
    isAdmin.set(false);
    TestBed.tick();
    expect(fixture.componentInstance.flight.active()).toBe(false);
    expect(requestTeleport).toHaveBeenCalledWith({ x: feet.x, z: feet.z });
    fixture.destroy();
  });

  it('a caixa do criador entrega à página o mesmo voo que o HUD usa', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthStore, useValue: { isAdmin: signal(true) } },
        { provide: WorldSyncStore, useValue: { requestTeleport: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(WorldCreatorToolsComponent);
    fixture.componentRef.setInput('layout', layout);
    fixture.detectChanges();
    const tools = fixture.componentInstance;
    tools.flight.toggle();
    expect(tools.flight.read().active).toBe(true);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('cov-world-free-flight-hud'),
    ).not.toBeNull();
    fixture.destroy();
  });
});
