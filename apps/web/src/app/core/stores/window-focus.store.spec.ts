import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WindowFocusStore } from './window-focus.store';

const WINDOW_EVENTS = ['blur', 'focus', 'pagehide', 'pageshow'] as const;

describe('WindowFocusStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(platform: 'browser' | 'server' = 'browser'): WindowFocusStore {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: platform }] });
    return TestBed.inject(WindowFocusStore);
  }

  it('lê o estado inicial de document.hidden ao ser criado', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);

    expect(setup().isInBackground()).toBe(true);
  });

  it('considera a aba oculta como segundo plano mesmo com foco na janela', () => {
    const store = setup();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);

    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.isInBackground()).toBe(true);

    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(store.isInBackground()).toBe(false);
  });

  it.each(WINDOW_EVENTS)('reavalia o foco no evento %s da janela', (eventName) => {
    const store = setup();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    globalThis.dispatchEvent(new Event(eventName));
    expect(store.isInBackground()).toBe(true);

    hasFocus.mockReturnValue(true);
    globalThis.dispatchEvent(new Event(eventName));
    expect(store.isInBackground()).toBe(false);
  });

  it('para de ouvir os eventos depois de destruído', () => {
    const store = setup();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    store.ngOnDestroy();
    globalThis.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new Event('visibilitychange'));

    expect(store.isInBackground()).toBe(false);
  });

  it('no servidor não registra ouvintes e fica sempre em primeiro plano', () => {
    const addWindowListener = vi.spyOn(globalThis, 'addEventListener');
    const addDocumentListener = vi.spyOn(document, 'addEventListener');
    const removeWindowListener = vi.spyOn(globalThis, 'removeEventListener');

    const store = setup('server');
    store.ngOnDestroy();

    expect(store.isInBackground()).toBe(false);
    expect(addWindowListener).not.toHaveBeenCalled();
    expect(addDocumentListener).not.toHaveBeenCalled();
    expect(removeWindowListener).not.toHaveBeenCalled();
  });
});
