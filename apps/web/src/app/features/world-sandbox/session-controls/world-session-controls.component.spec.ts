import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WorldPerfStore } from '../../../core/stores/world-perf.store';
import { WorldSessionStore } from '../../../core/stores/world-session.store';
import { WorldSessionControlsComponent } from './world-session-controls.component';

interface FakePage {
  fullscreenEnabled: boolean;
  fullscreenElement: Element | null;
  documentElement: { requestFullscreen: ReturnType<typeof vi.fn> };
  exitFullscreen: ReturnType<typeof vi.fn>;
}

function fakePage(fullscreenEnabled: boolean): FakePage {
  const page: FakePage = {
    fullscreenEnabled,
    fullscreenElement: null,
    documentElement: { requestFullscreen: vi.fn() },
    exitFullscreen: vi.fn(),
  };
  page.documentElement.requestFullscreen.mockImplementation(() => {
    page.fullscreenElement = document.body;
    return Promise.resolve();
  });
  page.exitFullscreen.mockImplementation(() => {
    page.fullscreenElement = null;
    return Promise.resolve();
  });
  return page;
}

function setup(fullscreenEnabled = true) {
  const page = fakePage(fullscreenEnabled);
  const session = {
    minimize: vi.fn(() => Promise.resolve(true)),
    leave: vi.fn(() => Promise.resolve()),
  };
  const visible = signal(false);
  const perf = {
    visible: visible.asReadonly(),
    toggle: vi.fn(() => visible.update((open) => !open)),
  };
  TestBed.configureTestingModule({
    imports: [WorldSessionControlsComponent],
    providers: [
      { provide: WorldSessionStore, useValue: session },
      { provide: WorldPerfStore, useValue: perf },
      { provide: DOCUMENT, useValue: page },
    ],
  });
  const component = TestBed.runInInjectionContext(() => new WorldSessionControlsComponent());
  return { component, page, session, perf };
}

describe('WorldSessionControlsComponent', () => {
  it('toggles real fullscreen on the whole page and tracks the browser state', async () => {
    const { component, page } = setup();
    expect(component.fullscreenSupported).toBe(true);
    expect(component.fullscreenLabel()).toBe('Tela cheia');

    await component.onToggleFullscreen();
    component.syncFullscreen();
    expect(page.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(component.fullscreenActive()).toBe(true);
    expect(component.fullscreenLabel()).toBe('Sair da tela cheia');

    await component.onToggleFullscreen();
    component.syncFullscreen();
    expect(page.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(component.fullscreenActive()).toBe(false);
  });

  it('leaves fullscreen before minimizing or leaving the world', async () => {
    const { component, page, session } = setup();
    await component.onToggleFullscreen();
    await component.onMinimize();
    expect(page.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(session.minimize).toHaveBeenCalledTimes(1);

    await component.onLeave();
    expect(page.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(session.leave).toHaveBeenCalledTimes(1);
  });

  it('hides the fullscreen option where the browser does not allow it', () => {
    const { component } = setup(false);
    expect(component.fullscreenSupported).toBe(false);
  });

  it('toggles the PerfHUD directly from the world session bar', () => {
    const { component, perf } = setup();
    expect(component.perfLabel()).toContain('Mostrar');
    expect(component.perfLabel()).toContain('FPS');

    component.perf.toggle();
    expect(perf.toggle).toHaveBeenCalledTimes(1);
    expect(component.perf.visible()).toBe(true);
    expect(component.perfLabel()).toContain('Ocultar');
    expect(component.perfLabel()).toContain('FPS');
  });
});
