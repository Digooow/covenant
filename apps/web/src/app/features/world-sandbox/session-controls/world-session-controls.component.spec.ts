import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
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
  TestBed.configureTestingModule({
    imports: [WorldSessionControlsComponent],
    providers: [
      { provide: WorldSessionStore, useValue: session },
      { provide: DOCUMENT, useValue: page },
    ],
  });
  const component = TestBed.runInInjectionContext(() => new WorldSessionControlsComponent());
  return { component, page, session };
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
});
