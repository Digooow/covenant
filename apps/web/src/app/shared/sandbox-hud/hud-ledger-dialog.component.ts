import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  output,
  viewChild,
} from '@angular/core';
import { DialogLightDismissDirective } from '../directives/dialog-light-dismiss.directive';
import { totalCarriedWeightKg } from './sandbox-hud.mappers';
import type { HudInventoryItem, HudJournalEntry, HudLedgerTab } from './sandbox-hud.models';

const CATEGORY_LABELS: Readonly<Record<HudInventoryItem['category'], string>> = {
  outfit: 'Traje',
  survival: 'Sobrevivência',
  tool: 'Ferramenta',
  materialBruto: 'Material bruto',
  materialRefinado: 'Material refinado',
  ferramenta: 'Ferramenta',
  arma: 'Arma',
  vestimenta: 'Vestimenta',
  consumivel: 'Consumível',
  semente: 'Semente',
  especial: 'Especial',
};

const LEDGER_TABS: ReadonlyArray<readonly [HudLedgerTab, string]> = [
  ['inventory', 'Inventário'],
  ['journal', 'Diário'],
];

@Component({
  selector: 'cov-hud-ledger-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogLightDismissDirective],
  templateUrl: './hud-ledger-dialog.component.html',
  styleUrl: './hud-ledger-dialog.component.scss',
})
export class HudLedgerDialogComponent {
  readonly tab = input<HudLedgerTab | null>(null);
  readonly items = input<readonly HudInventoryItem[]>([]);
  readonly journal = input<readonly HudJournalEntry[]>([]);
  readonly carryCapacityKg = input(0);

  readonly tabChange = output<HudLedgerTab>();
  readonly closed = output<void>();

  readonly tabs = LEDGER_TABS;
  readonly categoryLabels = CATEGORY_LABELS;
  readonly carriedKg = computed(() => totalCarriedWeightKg(this.items()));
  readonly overloaded = computed(() => this.carriedKg() > this.carryCapacityKg());

  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('ledgerDialogEl');

  constructor() {
    effect(() => {
      const open = this.tab() !== null;
      const dialog = this.dialogRef()?.nativeElement;
      if (!dialog) return;
      // showModal num <dialog> fora do DOM (mundo minimizado) lança InvalidStateError.
      if (open && dialog.isConnected && !dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
        return;
      }
      if (!open && dialog.open) dialog.close();
    });
  }

  onNativeClose(): void {
    if (this.tab() !== null) this.closed.emit();
  }

  formatDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  }
}
