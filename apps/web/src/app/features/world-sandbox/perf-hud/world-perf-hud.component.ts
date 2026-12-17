import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { type PerfPreference, WORLD_PERF_PROFILES } from '@covenant/shared';
import { QualityStore } from '../../../core/stores/quality.store';
import { WorldPerfStore } from '../../../core/stores/world-perf.store';

const TIER_CHOICES: readonly (readonly [PerfPreference, string])[] = [
  ['auto', 'Auto'],
  ['ultra', 'Ultra'],
  ['balanced', 'Equil.'],
  ['lite', 'Lite'],
];

const PRESSURE_LABELS: Readonly<Record<string, string>> = {
  nominal: 'Nominal',
  fair: 'Moderada',
  serious: 'Alta',
  critical: 'Crítica',
  unavailable: 'n/d',
};

@Component({
  selector: 'cov-world-perf-hud',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './world-perf-hud.component.html',
  styleUrl: './world-perf-hud.component.scss',
  host: {
    '(window:keydown)': 'onKeydown($event)',
  },
})
export class WorldPerfHudComponent {
  readonly perf = inject(WorldPerfStore);
  readonly quality = inject(QualityStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly tierChoices = TIER_CHOICES;
  readonly copyState = signal<'idle' | 'copied' | 'failed'>('idle');

  readonly profileLabel = computed(() => WORLD_PERF_PROFILES[this.perf.profileId()].label);
  readonly pressureLabel = computed(() => PRESSURE_LABELS[this.perf.cpuPressure()] ?? 'n/d');

  onKeydown(event: KeyboardEvent): void {
    if (event.repeat || !this.host.nativeElement.isConnected) return;
    if (event.ctrlKey && event.shiftKey && event.code === 'KeyP') {
      event.preventDefault();
      this.perf.toggle();
    }
  }

  async copyReport(): Promise<void> {
    const report = this.perf.buildReport();
    const clipboard = globalThis.navigator?.clipboard;
    if (!report || !clipboard) {
      this.copyState.set('failed');
      return;
    }
    try {
      await clipboard.writeText(JSON.stringify(report, null, 2));
      this.copyState.set('copied');
    } catch {
      this.copyState.set('failed');
    }
  }
}
