import { Injectable, computed, signal } from '@angular/core';
import { HUD_HOTBAR_SLOT_COUNT, type HudLedgerTab } from './sandbox-hud.models';

/** Estado efêmero da HUD (escopo do componente, não global): slot ativo e janela aberta. */
@Injectable()
export class SandboxHudStore {
  private readonly activeSlotSignal = signal(0);
  private readonly ledgerTabSignal = signal<HudLedgerTab | null>(null);

  readonly activeSlotIndex = this.activeSlotSignal.asReadonly();
  readonly ledgerTab = this.ledgerTabSignal.asReadonly();
  readonly ledgerOpen = computed(() => this.ledgerTabSignal() !== null);

  selectSlot(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= HUD_HOTBAR_SLOT_COUNT) return;
    this.activeSlotSignal.set(index);
  }

  cycleSlot(step: 1 | -1): void {
    const next = (this.activeSlotSignal() + step + HUD_HOTBAR_SLOT_COUNT) % HUD_HOTBAR_SLOT_COUNT;
    this.activeSlotSignal.set(next);
  }

  openLedger(tab: HudLedgerTab): void {
    this.ledgerTabSignal.set(tab);
  }

  toggleLedger(tab: HudLedgerTab): void {
    this.ledgerTabSignal.update((current) => (current === tab ? null : tab));
  }

  closeLedger(): void {
    this.ledgerTabSignal.set(null);
  }
}
