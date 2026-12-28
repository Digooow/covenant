import { TestBed } from '@angular/core/testing';
import type { WorldObjectListeners } from '../services/world-object-channel';
import { TREE_CUT_CODE, WorldTreeCutComponent } from './world-tree-cut.component';

const OBJECT_ID = '68:60:1:1';
const EVENT = {
  mapId: 'atlas' as const,
  change: { objectId: OBJECT_ID, cutAtMs: 1, regrowAtMs: 2 },
  serverNowMs: 1,
};

function setup() {
  vi.useFakeTimers();
  let listeners: WorldObjectListeners | null = null;
  const stop = vi.fn();
  const channel = {
    cut: vi.fn(() => true),
    listen: vi.fn((next: WorldObjectListeners) => {
      listeners = next;
      return stop;
    }),
  };
  const objects = {
    insideRegion: vi.fn(() => false),
    nearestTree: vi.fn((): { objectId: string } | null => ({ objectId: OBJECT_ID })),
    applyChange: vi.fn(),
    resync: vi.fn(() => Promise.resolve()),
  };
  const fixture = TestBed.createComponent(WorldTreeCutComponent);
  fixture.componentRef.setInput('objects', objects);
  fixture.componentRef.setInput('channel', channel);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const settle = (ms = 250) => {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  };
  return { channel, fixture, host, listeners: () => listeners, objects, settle, stop };
}

const press = (init: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { code: TREE_CUT_CODE, ...init }));

describe('WorldTreeCutComponent', () => {
  afterEach(() => vi.useRealTimers());

  it('só mostra o botão com uma árvore ao alcance', () => {
    const { fixture, host, objects, settle } = setup();
    expect(host.querySelector('button')).toBeNull();
    settle();
    expect(host.querySelector('button')?.textContent).toContain('Cortar árvore');
    objects.nearestTree.mockReturnValue(null);
    settle();
    expect(host.querySelector('button')).toBeNull();
    press();
    fixture.destroy();
  });

  it('diz se o jogador está dentro da região de teste', () => {
    const { fixture, host, objects, settle } = setup();
    const place = () => host.querySelector('.world-tree-cut__place')?.textContent;
    settle();
    expect(place()).toContain('vá para x 4700, z 3600');
    objects.insideRegion.mockReturnValue(true);
    settle();
    expect(place()).toContain('Você está na região de teste');
    fixture.destroy();
  });

  it('corta com G ou com o botão, sem repetir a tecla presa', () => {
    const { channel, fixture, host, settle } = setup();
    settle();
    press();
    press({ repeat: true });
    press({ ctrlKey: true });
    expect(channel.cut).toHaveBeenCalledExactlyOnceWith(OBJECT_ID);
    host.querySelector('button')?.click();
    expect(channel.cut).toHaveBeenCalledTimes(2);
    fixture.destroy();
  });

  it('aplica o corte de qualquer jogador e só fala do que eu cortei', () => {
    const { fixture, host, listeners, objects, settle } = setup();
    settle();
    listeners()?.onState(EVENT);
    expect(objects.applyChange).toHaveBeenCalledWith(EVENT.change, EVENT.serverNowMs);
    settle(0);
    expect(host.querySelector('output')?.textContent).toBe('');
    press();
    listeners()?.onState(EVENT);
    settle(0);
    expect(host.querySelector('output')?.textContent).toContain('Árvore cortada');
    settle(5_000);
    expect(host.querySelector('output')?.textContent).toBe('');
    fixture.destroy();
  });

  it('mostra o motivo da recusa, avisa sem conexão e relê as mudanças na volta', () => {
    const { channel, fixture, host, listeners, objects, settle, stop } = setup();
    settle();
    listeners()?.onError('Chegue mais perto da árvore.');
    settle(0);
    expect(host.querySelector('output')?.textContent).toContain('Chegue mais perto');
    channel.cut.mockReturnValue(false);
    press();
    settle(0);
    expect(host.querySelector('output')?.textContent).toContain('Sem conexão');
    listeners()?.onReconnect();
    expect(objects.resync).toHaveBeenCalledOnce();
    fixture.destroy();
    expect(stop).toHaveBeenCalled();
  });
});
