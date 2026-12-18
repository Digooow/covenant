import { TestBed } from '@angular/core/testing';
import { FREE_FLIGHT_TOGGLE_CODE, WorldFreeFlightStore } from './world-free-flight.store';

function createStore(): WorldFreeFlightStore {
  TestBed.configureTestingModule({ providers: [WorldFreeFlightStore] });
  return TestBed.inject(WorldFreeFlightStore);
}

describe('WorldFreeFlightStore', () => {
  it('começa no chão e ignora as teclas de voo até decolar', () => {
    const store = createStore();
    expect(store.read()).toEqual({ active: false, noclip: false, speedMultiplier: 1, vertical: 0 });
    expect(store.keydown('Space')).toBeNull();
    expect(store.keydown('KeyN')).toBeNull();
    expect(store.read().vertical).toBe(0);
  });

  it('decola e pousa com F', () => {
    const store = createStore();
    expect(store.keydown(FREE_FLIGHT_TOGGLE_CODE)).toBe('took-off');
    expect(store.active()).toBe(true);
    expect(store.keydown(FREE_FLIGHT_TOGGLE_CODE)).toBe('landed');
    expect(store.active()).toBe(false);
  });

  it('sobe e desce enquanto a tecla está segura', () => {
    const store = createStore();
    store.toggle();
    expect(store.keydown('Space')).toBe('handled');
    expect(store.read().vertical).toBe(1);
    store.keydown('KeyC');
    expect(store.read().vertical).toBe(0);
    store.keyup('Space');
    expect(store.read().vertical).toBe(-1);
    store.releaseKeys();
    expect(store.read().vertical).toBe(0);
  });

  it('muda a velocidade, liga o noclip e ignora outras teclas', () => {
    const store = createStore();
    store.toggle();
    store.keydown('Equal');
    store.keydown('BracketRight');
    expect(store.speedMultiplier()).toBe(4);
    store.keydown('Minus');
    expect(store.speedMultiplier()).toBe(2);
    expect(store.keydown('KeyN')).toBe('handled');
    expect(store.noclip()).toBe(true);
    expect(store.keydown('KeyW')).toBeNull();
  });

  it('solta as teclas ao pousar', () => {
    const store = createStore();
    store.toggle();
    store.keydown('KeyE');
    store.land();
    expect(store.read()).toMatchObject({ active: false, vertical: 0 });
  });
});
