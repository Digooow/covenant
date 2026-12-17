import { TestBed } from '@angular/core/testing';
import { HUD_HOTBAR_SLOT_COUNT } from './sandbox-hud.models';
import { SandboxHudStore } from './sandbox-hud.store';

describe('SandboxHudStore', () => {
  let store: SandboxHudStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [SandboxHudStore] });
    store = TestBed.inject(SandboxHudStore);
  });

  it('starts on the first hotbar slot with the ledger closed', () => {
    expect(store.activeSlotIndex()).toBe(0);
    expect(store.ledgerTab()).toBeNull();
    expect(store.ledgerOpen()).toBe(false);
  });

  it('selects only valid integer slots inside the hotbar', () => {
    store.selectSlot(3);
    expect(store.activeSlotIndex()).toBe(3);

    for (const invalid of [-1, HUD_HOTBAR_SLOT_COUNT, 1.5, Number.NaN]) {
      store.selectSlot(invalid);
      expect(store.activeSlotIndex()).toBe(3);
    }
  });

  it('cycles slots forward and backward wrapping at both ends', () => {
    store.cycleSlot(-1);
    expect(store.activeSlotIndex()).toBe(HUD_HOTBAR_SLOT_COUNT - 1);

    store.cycleSlot(1);
    expect(store.activeSlotIndex()).toBe(0);

    store.cycleSlot(1);
    expect(store.activeSlotIndex()).toBe(1);
  });

  it('opens, switches, toggles and closes the ledger tabs', () => {
    store.openLedger('inventory');
    expect(store.ledgerTab()).toBe('inventory');
    expect(store.ledgerOpen()).toBe(true);

    store.toggleLedger('journal');
    expect(store.ledgerTab()).toBe('journal');

    store.toggleLedger('journal');
    expect(store.ledgerOpen()).toBe(false);

    store.openLedger('inventory');
    store.closeLedger();
    expect(store.ledgerTab()).toBeNull();
  });
});
