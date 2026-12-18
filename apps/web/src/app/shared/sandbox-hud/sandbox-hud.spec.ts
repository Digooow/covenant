import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { getCharacterOriginByKey } from '@covenant/shared';
import { buildHotbarSlots, buildSurvivalWarnings, buildVitalBars } from './sandbox-hud.mappers';
import type { HudInventoryItem, HudVitalsSnapshot } from './sandbox-hud.models';
import { SandboxHudComponent } from './sandbox-hud.component';

const VITALS: HudVitalsSnapshot = {
  hpCurrent: 90,
  hpMax: 120,
  staminaCurrent: 40,
  staminaMax: 80,
  manaCurrent: 0,
  manaMax: 50,
  hungerCurrent: 25,
  thirstCurrent: 80,
  fatigueCurrent: 75,
  carryCapacityKg: 30,
};

const STARTER_ITEMS: readonly HudInventoryItem[] = getCharacterOriginByKey('highlands').starterKit;

@Component({
  imports: [SandboxHudComponent],
  template: `<cov-sandbox-hud
    [vitals]="vitals"
    [items]="items"
    characterName="Valen"
    (slotActivated)="activated.set($event)"
  />`,
})
class HudHostComponent {
  readonly vitals = VITALS;
  readonly items = STARTER_ITEMS;
  readonly activated = signal<number | null>(null);
}

function pressKey(key: string, target: EventTarget = document): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

describe('Sandbox HUD mappers', () => {
  it('maps vitals to clamped percentages and only surfaces urgent survival meters', () => {
    expect(buildVitalBars(VITALS).map((bar) => bar.percent)).toEqual([75, 50, 0]);
    expect(buildSurvivalWarnings(VITALS).map((warning) => warning.tone)).toEqual([
      'hunger',
      'fatigue',
    ]);
    expect(buildSurvivalWarnings({ ...VITALS, hungerCurrent: 90, fatigueCurrent: 10 })).toEqual([]);
  });

  it('always renders eight hotbar slots padding empty ones with null', () => {
    const slots = buildHotbarSlots(STARTER_ITEMS);
    expect(slots).toHaveLength(8);
    expect(slots[0]?.item?.key).toBe(STARTER_ITEMS[0]?.key);
    expect(slots[7]?.item).toBeNull();
    expect(slots.map((slot) => slot.hotkey).join('')).toBe('12345678');
  });
});

describe('SandboxHudComponent', () => {
  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    await TestBed.configureTestingModule({ imports: [HudHostComponent] }).compileComponents();
  });

  it('renders essential vitals, the name and the hotbar without opening the ledger', async () => {
    const fixture = TestBed.createComponent(HudHostComponent);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.hud-vitals__name')?.textContent).toContain('Valen');
    expect(host.querySelectorAll('meter')).toHaveLength(3);
    expect(host.querySelectorAll('.hud-slot')).toHaveLength(8);
    expect(host.querySelector('.hud-ledger__card')).toBeNull();
  });

  it('selects slots with number keys and emits the active slot to the world', async () => {
    const fixture = TestBed.createComponent(HudHostComponent);
    await fixture.whenStable();

    pressKey('3');
    await fixture.whenStable();

    const active = (fixture.nativeElement as HTMLElement).querySelector('.hud-slot--active');
    expect(active?.getAttribute('aria-label')).toContain('Atalho 3');
    expect(fixture.componentInstance.activated()).toBe(2);
  });

  it('toggles inventory and journal tabs with I/J and ignores keys typed in inputs', async () => {
    const fixture = TestBed.createComponent(HudHostComponent);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    pressKey('i');
    await fixture.whenStable();
    expect(host.querySelectorAll('.hud-item')).toHaveLength(STARTER_ITEMS.length);

    pressKey('j');
    await fixture.whenStable();
    expect(host.querySelector('.hud-ledger__empty')?.textContent).toContain('Nenhuma anotação');

    pressKey('j');
    await fixture.whenStable();
    expect(host.querySelector('.hud-ledger__card')).toBeNull();

    const field = document.createElement('input');
    document.body.append(field);
    pressKey('i', field);
    await fixture.whenStable();
    expect(host.querySelector('.hud-ledger__card')).toBeNull();
    field.remove();
  });

  it('ignores I, J and 1–6 while the world is minimized (HUD alive outside the DOM)', async () => {
    const fixture = TestBed.createComponent(HudHostComponent);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const parent = host.parentNode;
    host.remove();

    const slotKey = new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true });
    document.dispatchEvent(slotKey);
    pressKey('i');
    await fixture.whenStable();

    expect(slotKey.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.activated()).toBeNull();
    expect(host.querySelector('.hud-ledger__card')).toBeNull();
    parent?.appendChild(host);
  });
});
