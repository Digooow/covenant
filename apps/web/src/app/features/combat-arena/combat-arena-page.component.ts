import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { COMBAT_ARENA, type CombatUnit } from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { CovMainHeadingDirective } from '../../shared/directives/main-heading.directive';
import { CombatArenaStore } from './services/combat-arena.store';

export interface CombatArenaCell {
  readonly key: string;
  readonly col: number;
  readonly row: number;
  readonly unit: CombatUnit | null;
  readonly reachable: boolean;
  readonly targetable: boolean;
}

const RESULT_TEXT = {
  victory: 'Vitória! A arena é sua.',
  defeat: 'Derrota. A Vanguarda tombou.',
  timeout: 'O tempo da arena acabou.',
} as const;

function cellLabel(cell: CombatArenaCell): string {
  const place = `Casa ${cell.col + 1}-${cell.row + 1}`;
  if (cell.unit && cell.unit.hp > 0) {
    const action = cell.targetable ? ', atacar' : '';
    return `${place}: ${cell.unit.name}, ${cell.unit.hp} de ${cell.unit.maxHp} de vida${action}`;
  }
  return cell.reachable ? `${place}: andar para cá` : `${place}: vazia`;
}

@Component({
  selector: 'cov-combat-arena-page',
  imports: [CovMainHeadingDirective, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './combat-arena-page.component.html',
  styleUrl: './combat-arena-page.component.scss',
})
export class CombatArenaPageComponent {
  readonly store = inject(CombatArenaStore);
  private readonly auth = inject(AuthStore);
  readonly columns = COMBAT_ARENA.COLUMNS;

  readonly cells = computed<readonly CombatArenaCell[]>(() => {
    const units = this.store.match()?.units.filter((unit) => unit.hp > 0) ?? [];
    const targets = this.store.targets();
    const cells: CombatArenaCell[] = [];
    for (let row = 0; row < COMBAT_ARENA.ROWS; row += 1) {
      for (let col = 0; col < COMBAT_ARENA.COLUMNS; col += 1) {
        const unit =
          units.find(
            (candidate) => candidate.position.col === col && candidate.position.row === row,
          ) ?? null;
        cells.push({
          key: `${col}:${row}`,
          col,
          row,
          unit,
          reachable: this.store.isReachable({ col, row }),
          targetable: unit !== null && targets.has(unit.id),
        });
      }
    }
    return cells;
  });

  readonly recentLog = computed(() => [...(this.store.match()?.log ?? [])].reverse());

  readonly result = computed(() => {
    const status = this.store.match()?.status;
    if (status === 'victory') return RESULT_TEXT.victory;
    if (status !== 'defeat') return null;
    // Derrota com o herói de pé é o limite de turnos, não queda em combate.
    const heroAlive = (this.store.hero()?.hp ?? 0) > 0;
    return heroAlive ? RESULT_TEXT.timeout : RESULT_TEXT.defeat;
  });

  constructor() {
    effect(() => {
      if (this.auth.canAccessProtectedFeatures()) {
        untracked(() => {
          if (!this.store.match() && !this.store.busy()) this.store.resume();
        });
      }
    });
  }

  onCell(cell: CombatArenaCell): void {
    if (cell.unit?.side === 'foe') {
      this.store.attack(cell.unit.id);
      return;
    }
    this.store.moveTo({ col: cell.col, row: cell.row });
  }

  isCellDisabled(cell: CombatArenaCell): boolean {
    return this.store.busy() || (!cell.reachable && !cell.targetable);
  }

  label(cell: CombatArenaCell): string {
    return cellLabel(cell);
  }

  hpPercent(unit: CombatUnit): number {
    return Math.round((unit.hp / unit.maxHp) * 100);
  }
}
