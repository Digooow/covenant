import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { buildSurvivalWarnings, buildVitalBars } from './sandbox-hud.mappers';
import type { HudVitalsSnapshot } from './sandbox-hud.models';

@Component({
  selector: 'cov-hud-vitals',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hud-vitals.component.html',
  styleUrl: './hud-vitals.component.scss',
})
export class HudVitalsComponent {
  readonly vitals = input.required<HudVitalsSnapshot>();
  readonly characterName = input('');

  readonly bars = computed(() => buildVitalBars(this.vitals()));
  readonly warnings = computed(() => buildSurvivalWarnings(this.vitals()));
}
