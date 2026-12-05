import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { itemMonogram } from './sandbox-hud.mappers';
import type { HudHotbarSlot, HudLedgerTab } from './sandbox-hud.models';

@Component({
  selector: 'cov-hud-hotbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-hotbar.component.html',
  styleUrl: './hud-hotbar.component.scss',
})
export class HudHotbarComponent {
  readonly slots = input.required<readonly HudHotbarSlot[]>();
  readonly activeIndex = input(0);
  readonly ledgerTab = input<HudLedgerTab | null>(null);

  readonly slotSelected = output<number>();
  readonly ledgerToggled = output<HudLedgerTab>();

  readonly monogram = itemMonogram;

  slotLabel(slot: HudHotbarSlot): string {
    const content = slot.item ? `${slot.item.name} ×${slot.item.quantity}` : 'vazio';
    return `Atalho ${slot.hotkey}: ${content}`;
  }
}
