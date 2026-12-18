import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { isTypingTarget } from '../dom/typing-target.util';
import { HudHotbarComponent } from './hud-hotbar.component';
import { HudLedgerDialogComponent } from './hud-ledger-dialog.component';
import { HudVitalsComponent } from './hud-vitals.component';
import { buildHotbarSlots } from './sandbox-hud.mappers';
import {
  HUD_HOTBAR_SLOT_COUNT,
  type HudInventoryItem,
  type HudJournalEntry,
  type HudLedgerTab,
  type HudVitalsSnapshot,
} from './sandbox-hud.models';
import { SandboxHudStore } from './sandbox-hud.store';

const LEDGER_HOTKEYS: Readonly<Record<string, HudLedgerTab>> = { i: 'inventory', j: 'journal' };

@Component({
  selector: 'cov-sandbox-hud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HudVitalsComponent, HudHotbarComponent, HudLedgerDialogComponent],
  providers: [SandboxHudStore],
  templateUrl: './sandbox-hud.component.html',
  styleUrl: './sandbox-hud.component.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class SandboxHudComponent {
  readonly store = inject(SandboxHudStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly vitals = input.required<HudVitalsSnapshot>();
  readonly items = input<readonly HudInventoryItem[]>([]);
  readonly journal = input<readonly HudJournalEntry[]>([]);
  readonly characterName = input('');

  readonly slotActivated = output<number>();

  readonly hotbarSlots = computed(() => buildHotbarSlots(this.items()));

  selectSlot(index: number): void {
    this.store.selectSlot(index);
    this.slotActivated.emit(this.store.activeSlotIndex());
  }

  onKeydown(event: KeyboardEvent): void {
    // Com o mundo minimizado o HUD segue vivo fora do DOM; I, J e 1–6 não devem agir.
    if (!this.host.nativeElement.isConnected) return;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTypingTarget(event.target)) return;

    const ledgerTab = LEDGER_HOTKEYS[event.key.toLowerCase()];
    if (ledgerTab) {
      event.preventDefault();
      this.store.toggleLedger(ledgerTab);
      return;
    }
    if (this.store.ledgerOpen()) return;

    const slotNumber = Number(event.key);
    if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > HUD_HOTBAR_SLOT_COUNT)
      return;
    event.preventDefault();
    this.selectSlot(slotNumber - 1);
  }
}
